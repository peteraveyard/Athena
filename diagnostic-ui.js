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

function renderDiagnostic() {
  const { turns, root, rootApproved, draft, approved } = diagnosticState;
  diagnosticSummary.hidden = !turns.length && !root;
  diagnosticHistory.hidden = !turns.length;
  diagnosticStage.textContent = approved ? 'Capability model approved'
    : draft ? 'Draft capabilities ready for review'
    : rootApproved ? 'Root Definition approved'
    : root ? 'Root Definition ready for review' : 'Defining the Root Definition';
  diagnosticReply.textContent = turns.findLast(turn => turn.speaker === 'Athena')?.message ?? '';

  transcript.replaceChildren();
  for (const turn of diagnosticState.turns) {
    const line = document.createElement('p');
    const speaker = document.createElement('strong');
    speaker.textContent = turn.speaker + ' ';
    line.append(speaker, turn.message);
    transcript.append(line);
  }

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
      approve.disabled = requesting;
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

  modelForm.hidden = !diagnosticState.draft || !!diagnosticState.approved;
  modelForm.replaceChildren();
  if (diagnosticState.draft && !diagnosticState.approved) {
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
  if (requesting || diagnosticState.rootApproved) return;
  const root = currentRoot();
  if (!root.definition) {
    banner.textContent = 'Enter a Root Definition before approving it.';
    return;
  }
  if (saveDiagnostic({ ...diagnosticState, root, rootApproved: true })) {
    refiningRoot = false;
    renderDiagnostic();
    banner.textContent = 'Root Definition approved. Tell Athena what the business needs to be able to do, or ask for a draft model.';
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
  if (requesting || !diagnosticState.rootApproved || !diagnosticState.draft) return;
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

promptForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (requesting) return;
  const message = promptField.value.trim();
  if (!message) return;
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
    const response = await fetch('/api/diagnostic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
      body: JSON.stringify({
        phase: draft.rootApproved ? 'capabilities' : 'root',
        context: {
          opening: draft.turns[0]?.message,
          turns: draft.turns.slice(-10),
          draftRoot: draft.rootApproved ? null : draft.root,
          approvedRoot: draft.rootApproved ? draft.root : null,
          capabilities: draft.approved ?? draft.draft
        },
        message
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    const next = {
      ...draft,
      turns: [...draft.turns, { speaker: 'You', message }, { speaker: 'Athena', message: result.reply }]
    };
    if (!draft.rootApproved && result.root?.definition?.trim()) next.root = result.root;
    if (draft.rootApproved && !draft.approved && result.model?.capabilities?.length) {
      next.draft = result.model.capabilities.slice(0, 20).map(item => ({
        name: item.name.trim().slice(0, 90), description: item.description.trim().slice(0, 500)
      })).filter(item => item.name);
    }
    if (saveDiagnostic(next)) {
      replySaved = true;
      if (next.root !== draft.root) refiningRoot = false;
      banner.textContent = '';
    }
  } catch (error) {
    banner.textContent = error instanceof SyntaxError ? 'Athena could not reach the server. Try again.' : error.message;
  } finally {
    requesting = false;
    if (!replySaved) promptField.value = pendingPrompt;
    promptField.readOnly = false;
    byId('diagnostic-send').disabled = false;
    renderDiagnostic();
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
