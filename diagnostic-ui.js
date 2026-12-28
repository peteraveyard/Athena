const diagnosticKey = 'obsidian-athena.diagnostic.v1';
const rootFields = {
  definition: 'Root Definition',
  customers: 'Customers',
  actors: 'Actors',
  transformation: 'Transformation',
  worldview: 'Worldview',
  owner: 'Owner',
  constraints: 'Environmental constraints'
};

const byId = id => document.getElementById(id);
const promptForm = byId('diagnostic-prompt');
const promptField = byId('diagnostic-message');
const accessField = byId('diagnostic-code');
const banner = byId('diagnostic-status');
const transcript = byId('diagnostic-transcript');
const diagnosticSummary = byId('diagnostic-summary');
const diagnosticStage = byId('diagnostic-stage');
const diagnosticReply = byId('diagnostic-reply');
const diagnosticHistory = byId('diagnostic-history');
const rootForm = byId('diagnostic-root');
const modelForm = byId('diagnostic-model');

let diagnosticState = { turns: [], root: null, rootApproved: false, draft: null, approved: null };
let requesting = false;
let refiningRoot = false;
let showingDiagnosticModel = false;

try {
  const saved = localStorage.getItem(diagnosticKey);
  if (saved) diagnosticState = JSON.parse(saved);
} catch {
  banner.textContent = 'The saved diagnostic could not be read.';
}

function saveDiagnostic(next) {
  try {
    if (window.athenaProjects) window.athenaProjects.save(next);
    else localStorage.setItem(diagnosticKey, JSON.stringify(next));
  } catch {
    banner.textContent = 'The browser could not save this change. Try again.';
    return false;
  }
  diagnosticState = next;
  return true;
}

function field(label, value, multiline, limit) {
  const wrapper = document.createElement('label');
  wrapper.append(label);
  const input = document.createElement(multiline ? 'textarea' : 'input');
  input.value = value;
  input.maxLength = limit;
  if (multiline) input.rows = 2;
  wrapper.append(input);
  return { wrapper, input };
}

function diagnosticPhase(state) {
  if (!state.rootApproved) return 'root';
  if (state.approved) return 'capabilities';
  if (!state.baseline) return 'baseline';
  if (!state.guardrails) return 'guardrails';
  return 'capabilities';
}

function renderCheckpoint(phase) {
  const container = byId('diagnostic-checkpoint');
  container.replaceChildren();
  if (phase === 'root' && diagnosticState.evidence) {
    const details = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = 'CATWOE evidence';
    details.append(heading);
    for (const [key, answer] of Object.entries(diagnosticState.evidence)) {
      const line = document.createElement('p');
      line.textContent = rootFields[key] + ' · ' + answer.status + (answer.value ? ' · ' + answer.value : '');
      details.append(line);
    }
    container.append(details);
    return;
  }
  if (phase !== 'baseline' && phase !== 'guardrails') return;

  const form = document.createElement('form');
  const guidance = document.createElement('p');
  const existing = window.athenaProjects?.rootCanvasCapabilities().filter(item => item.name.trim()) ?? [];
  const fields = phase === 'baseline' ? {
    scope: 'Baseline scope', owner: 'Baseline owner', currency: 'How current is the baseline?'
  } : { value: 'Intended value', guardrails: 'Guardrails, exclusions, assumptions and dependencies' };
  guidance.textContent = phase === 'baseline'
    ? (existing.length ? 'Review the capabilities on the canvas: ' + existing.map(item => item.name).join(', ') + '. Confirm the scope, owner and currency before reusing them.'
      : 'No capabilities are recorded on this project canvas. Confirm if there is no adequate baseline to reuse.')
    : 'Record the intended value and guardrails. Leave unconfirmed targets open.';
  form.append(guidance);
  const inputs = Object.entries(fields).map(([key, label]) => {
    const entry = field(label, '', true, 1200);
    if (phase !== 'baseline' || existing.length) form.append(entry.wrapper);
    return [key, entry.input];
  });
  const actions = document.createElement('div');
  actions.className = 'diagnostic-actions';
  const options = phase === 'guardrails' ? [['continue', 'Confirm value and guardrails']]
    : [...(existing.length ? [['reuse', 'Confirm and reuse existing baseline']] : []),
      ['none', 'No adequate baseline']];
  for (const [value, label] of options) {
    const button = document.createElement('button');
    button.value = value;
    button.textContent = label;
    button.disabled = requesting;
    actions.append(button);
  }
  form.append(actions);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (requesting || diagnosticPhase(diagnosticState) !== phase) return;
    const answers = Object.fromEntries(inputs.map(([key, input]) => [key, input.value.trim()]));
    const reuse = phase === 'baseline' && event.submitter?.value === 'reuse';
    if (reuse && (!existing.length || Object.values(answers).some(value => !value))) {
      banner.textContent = 'Enter the baseline scope, owner and currency before confirming reuse.';
      return;
    }
    const next = phase === 'baseline'
      ? { ...diagnosticState, baseline: { decision: reuse ? 'reuse' : 'none', ...answers,
          ...(reuse ? { capabilities: existing } : {}) } }
      : { ...diagnosticState, guardrails: Object.fromEntries(
          Object.entries(answers).map(([key, value]) => [key, value || 'Unknown'])) };
    if (phase === 'guardrails' && next.baseline.decision === 'reuse') {
      next.approved = next.baseline.capabilities;
      next.draft = next.approved;
    }
    if (saveDiagnostic(next)) {
      banner.textContent = '';
      renderDiagnostic();
      if (next.approved) showDiagnosticModel();
    }
  });
  container.append(form);
}

const taskMenu = byId('task-menu');
const taskToggle = byId('task-toggle');
function toggleTasks(open) {
  taskMenu.hidden = !open;
  taskToggle.setAttribute('aria-expanded', String(open));
}
taskToggle.addEventListener('click', () => toggleTasks(taskMenu.hidden));
taskMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape') { toggleTasks(false); taskToggle.focus(); }
});
promptForm.addEventListener('focusin', () => toggleTasks(false));

// Keep project storage and the API in chronological order. Only the display runs backwards.
function renderConversation(turns = [], openQuestion = '') {
  const latest = turns.at(-1);
  const fromAthena = latest?.speaker === 'Athena';
  let message = latest?.message.trim() || '';
  let question = fromAthena ? openQuestion?.trim() : '';
  if (question && !message.includes(question)) message = [message, question].filter(Boolean).join('\n\n');
  if (fromAthena && !question) {
    // Keep a group of related questions together. A long answer must not bury the question.
    const lines = message.split(/\n+/);
    const questions = lines.filter(line => line.includes('?'));
    if (questions.length === 1) {
      const parts = questions[0].split(/(?<=[.!])\s+/);
      question = parts.find(part => part.includes('?'))?.trim() || '';
    }
  }
  const waiting = fromAthena && (!!question || message.includes('?'));
  byId('message-label').textContent = waiting ? 'Your reply' : 'Your message';
  diagnosticHistory.hidden = !turns.length;
  function entry(turn, current) {
    const row = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = turn.speaker;
    row.className = 'chat-turn';
    if (turn.speaker !== 'Athena') row.setAttribute('data-user','');
    row.append(name);
    if (current && waiting) {
      row.className += ' needs-reply';
      const cue = document.createElement('span');
      cue.textContent = 'Your turn';
      name.append(cue);
    }
    const body = document.createElement('p');
    body.textContent = current ? message : turn.message;
    if (current && question) {
      const focus = document.createElement('p');
      focus.className = 'question';
      focus.textContent = question;
      row.append(focus);
      body.textContent = message.replace(question, '').trim();
    }
    if (body.textContent) row.append(body);
    return row;
  }
  byId('latest-turn').replaceChildren(...(latest ? [entry(latest, true)] : []));
  byId('earlier-turns').replaceChildren(...turns.slice(0,-1).reverse().map(turn => entry(turn, false)));
  transcript.scrollTop = 0;
}

function revealConversation() {
  toggleTasks(false);
  transcript.scrollTop = 0;
  byId('latest-turn').scrollIntoView({ block:'nearest' });
}

function renderDiagnostic() {
  if (window.athenaWorkflow?.render()) return;
  const { turns, root, rootApproved, draft, approved } = diagnosticState;
  diagnosticSummary.hidden = !turns.length && !root;
  const phase = diagnosticPhase(diagnosticState);
  diagnosticStage.textContent = approved ? 'Capability model approved'
    : phase === 'baseline' ? 'Check the existing capability baseline'
    : phase === 'guardrails' ? 'Confirm intended value and guardrails'
    : draft ? 'Draft capabilities ready for review'
    : rootApproved ? 'Elicit capabilities'
    : root ? 'Root Definition ready for review' : 'Defining the Root Definition';
  diagnosticReply.textContent = turns.findLast(turn => turn.speaker === 'Athena' && (turn.phase ?? 'root') === phase)?.message ?? '';

  if (phase === 'root' && diagnosticState.openQuestion?.trim() &&
      !diagnosticReply.textContent.includes(diagnosticState.openQuestion.trim())) {
    diagnosticReply.textContent = [diagnosticReply.textContent, diagnosticState.openQuestion.trim()].filter(Boolean).join('\n\n');
  }
  renderCheckpoint(phase);
  renderConversation(turns, phase === 'root' ? diagnosticState.openQuestion : '');

  rootForm.hidden = !diagnosticState.root || diagnosticState.rootApproved;
  rootForm.replaceChildren();
  if (diagnosticState.root) {
    const heading = document.createElement('h3');
    heading.textContent = diagnosticState.rootApproved ? 'Approved Root Definition' : 'Draft Root Definition';
    rootForm.append(heading);
    for (const [key, label] of Object.entries(rootFields)) {
      const { wrapper, input } = field(label, diagnosticState.root[key] ?? '', true, 1200);
      input.name = key;
      input.required = key === 'definition';
      input.readOnly = diagnosticState.rootApproved || !refiningRoot;
      rootForm.append(wrapper);
    }
    if (!diagnosticState.rootApproved) {
      const approve = document.createElement('button');
      approve.textContent = 'Approve Root Definition';
      approve.className = 'primary';
      approve.disabled = requesting || Object.values(diagnosticState.evidence ?? {}).some(answer => answer.status === 'Disputed');
      const actions = document.createElement('div');
      actions.className = 'diagnostic-actions';
      const refine = document.createElement('button');
      refine.type = 'button';
      refine.textContent = 'Refine Root Definition';
      refine.disabled = requesting || refiningRoot;
      refine.addEventListener('click', () => {
        refiningRoot = true;
        for (const input of rootForm.querySelectorAll('textarea')) input.readOnly = false;
        refine.disabled = true;
        rootForm.elements.namedItem('definition').focus();
      });
      actions.append(refine, approve);
      rootForm.append(actions);
    }
  }

  modelForm.hidden = phase !== 'capabilities' || !diagnosticState.draft || !!diagnosticState.approved;
  modelForm.replaceChildren();
  if (!modelForm.hidden) {
    const title = document.createElement('h3');
    title.textContent = 'Draft capabilities';
    modelForm.append(title);
    for (const capability of diagnosticState.draft) {
      const name = field('Capability name', capability.name, false, 90);
      const description = field('Description', capability.description, true, 500);
      name.input.name = 'name';
      name.input.required = true;
      description.input.name = 'description';
      modelForm.append(name.wrapper, description.wrapper);
    }
    const approve = document.createElement('button');
    approve.textContent = 'Approve capability model';
    approve.className = 'primary';
    approve.disabled = requesting;
    modelForm.append(approve);
  }
  byId('view-diagnostic-model').hidden = !diagnosticState.approved;
  window.athenaCanvas?.render();
}

function currentRoot() {
  return Object.fromEntries(Object.keys(rootFields).map(key => [
    key, rootForm.elements.namedItem(key).value.trim() || (key === 'definition' ? '' : 'Unknown')
  ]));
}

function currentDraft() {
  if (modelForm.hidden) return diagnosticState.draft;
  const data = new FormData(modelForm);
  const descriptions = data.getAll('description');
  return data.getAll('name').map((name, index) => ({
    name: name.trim(), description: descriptions[index].trim()
  }));
}

rootForm.addEventListener('submit', event => {
  event.preventDefault();
  if (requesting || diagnosticState.rootApproved ||
      Object.values(diagnosticState.evidence ?? {}).some(answer => answer.status === 'Disputed')) return;
  const root = currentRoot();
  if (!root.definition) {
    banner.textContent = 'Enter a Root Definition before approving it.';
    return;
  }
  if (saveDiagnostic({ ...diagnosticState, root, rootApproved: true })) {
    refiningRoot = false;
    renderDiagnostic();
    banner.textContent = 'Root Definition approved. Check the existing capability baseline in the main area.';
    promptField.focus();
  }
});

function showDiagnosticModel() {
  closeEditor();
  showingDiagnosticModel = true;
  if (window.athenaProjects) window.athenaProjects.useApprovedCanvas();
  capabilities = diagnosticState.approved;
  modelAvailable = true;
  addButton.disabled = false;
  byId('canvas-root').textContent = diagnosticState.root.definition;
  byId('canvas-project').textContent = 'Approved diagnostic model';
  byId('view-original-model').hidden = false;
  render();
}

modelForm.addEventListener('submit', event => {
  event.preventDefault();
  if (requesting || diagnosticPhase(diagnosticState) !== 'capabilities' || !diagnosticState.draft) return;
  const draft = currentDraft();
  if (!draft.length || draft.some(capability => !capability.name)) {
    banner.textContent = 'Give each capability a name before approving the model.';
    return;
  }
  if (saveDiagnostic({ ...diagnosticState, draft, approved: draft })) {
    renderDiagnostic();
    showDiagnosticModel();
    banner.textContent = 'Capability model approved and saved.';
  }
});

// The deadline includes reading the response body. Restore the prompt on any failure.
async function askAthena(options, limit = 70000) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), limit);
  try {
    const response = await fetch('/api/diagnostic', { ...options, signal: controller.signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error || 'Athena could not complete the request. Please retry.');
    const answer = typeof result?.reply === 'string' ? result.reply.trim() : '';
    const question = typeof result?.openQuestion === 'string' ? result.openQuestion.trim() : '';
    const reply = [answer, question && !answer.includes(question) ? question : ''].filter(Boolean).join('\n\n');
    if (!reply) throw new Error('No reply received. Your message has been kept. Please retry.');
    return { ...result, reply };
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Athena timed out. Your message has been kept. Please retry.');
    if (error instanceof SyntaxError || error instanceof TypeError)
      throw new Error('Athena could not read the server response. Your message has been kept. Please retry.');
    throw error;
  } finally {
    clearTimeout(deadline);
  }
}

promptForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (requesting) return;
  if (window.athenaWorkflow && !window.athenaWorkflow.capabilitySelected()) {
    if (window.athenaWorkflow.problemSelected()) await window.athenaWorkflow.send();
    return;
  }
  const message = promptField.value.trim();
  if (!message) { banner.textContent = 'Type a question or describe what you want to change.'; return; }
  if (!accessField.value) {
    banner.textContent = 'Open Project, enter your AI access code, then return here and click Send to Athena. Your message is still here.';
    return;
  }
  const draft = {
    ...diagnosticState,
    root: rootForm.hidden ? diagnosticState.root : currentRoot(),
    draft: currentDraft()
  };
  if (!saveDiagnostic(draft)) return;
  const phase = diagnosticPhase(draft);
  requesting = true;
  const pendingPrompt = promptField.value;
  promptField.value = '';
  promptField.readOnly = true;
  promptField.focus();
  let replySaved = false;
  byId('diagnostic-send').disabled = true;
  for (const control of [...rootForm.elements, ...modelForm.elements]) control.disabled = true;
  banner.textContent = 'Athena is working on your reply…';

  try {
    const result = await askAthena({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
      body: JSON.stringify({
        phase,
        context: {
          opening: draft.turns[0]?.message,
          turns: draft.turns,
          evidence: draft.evidence,
          openQuestion: draft.openQuestion,
          baseline: draft.baseline,
          guardrails: draft.guardrails,
          draftRoot: draft.rootApproved ? null : draft.root,
          approvedRoot: draft.rootApproved ? draft.root : null,
          capabilities: draft.approved ?? draft.draft ?? window.athenaProjects?.rootCanvasCapabilities()
        },
        message
      })
    });
    const next = {
      ...draft,
      turns: [...draft.turns, { speaker: 'You', message }, { speaker: 'Athena', message: result.reply, phase }]
    };
    if (phase === 'root') {
      if (result.evidence) next.evidence = result.evidence;
      if (typeof result.openQuestion === 'string') next.openQuestion = result.openQuestion;
      if (result.root?.definition?.trim()) next.root = result.root;
    }
    if (phase === 'capabilities' && !draft.approved && result.model?.capabilities?.length) {
      next.draft = result.model.capabilities.slice(0, 20).map(item => ({
        name: item.name.trim().slice(0, 90), description: item.description.trim().slice(0, 500)
      })).filter(item => item.name);
      if (![...next.draft, ...window.athenaProjects.rootCanvasCapabilities()].some(item => /reporting|monitor.*report/i.test(item.name))) {
        next.draft.push({ name: "Monitoring/reporting", description: "Consider what stakeholders need to monitor, who needs the information and why." });
      }
    }
    if (saveDiagnostic(next)) {
      replySaved = true;
      if (next.root !== draft.root) refiningRoot = false;
      banner.textContent = '';
    }
  } catch (error) {
    banner.textContent = error.message;
  } finally {
    requesting = false;
    if (!replySaved) promptField.value = pendingPrompt;
    promptField.readOnly = false;
    byId('diagnostic-send').disabled = false;
    renderDiagnostic();
    if (replySaved && !diagnosticSummary.hidden) {
      diagnosticSummary.open = true;
      revealConversation();
    }
  }
});

byId('view-diagnostic-model').addEventListener('click', showDiagnosticModel);
byId('view-original-model').addEventListener('click', () => {
  closeEditor();
  showingDiagnosticModel = false;
  capabilities = originalCapabilities;
  modelAvailable = originalModelAvailable;
  addButton.disabled = !modelAvailable;
  byId('canvas-root').textContent = 'Obsidian Athena';
  byId('canvas-project').textContent = 'Obsidian Athena';
  byId('view-original-model').hidden = true;
  render();
});
renderDiagnostic();
