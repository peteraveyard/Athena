(() => {
  const workspace = byId('workflow-workspace');
  const intake = byId('workflow-intake');
  const capabilityWorkspace = byId('capability-workspace');
  const question = 'Briefly describe the workflow you want to change. What starts it, who is involved, and what should happen by the end?';
  const namespace = 'http://www.w3.org/2000/svg';
  let resize;
  let wasOpen = false;

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content) node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function svgElement(tag, attributes) {
    const node = document.createElementNS(namespace, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  function validateDiagram(diagram) {
    const { title, steps, edges, exclusions, openDecisions } = diagram ?? {};
    if (typeof title !== 'string' || !title.trim() || !Array.isArray(steps) ||
        steps.length < 4 || steps.length > 12 ||
        !steps.every(step => typeof step?.label === 'string' && step.label.trim() &&
          typeof step.role === 'string' && ['activity', 'decision', 'outcome'].includes(step.kind)) ||
        !Array.isArray(edges) || edges.length > 36 ||
        !edges.every(edge => Number.isInteger(edge?.from) && Number.isInteger(edge.to) &&
          edge.from >= 1 && edge.to > edge.from && edge.to <= steps.length && typeof edge.label === 'string') ||
        !steps.slice(1).every((_, index) => edges.some(edge => edge.to === index + 2)) ||
        ![exclusions, openDecisions].every(items => Array.isArray(items) && items.every(item => typeof item === 'string'))) {
      throw new Error('Athena returned an incomplete diagram. Your last message was restored so you can retry.');
    }
    return diagram;
  }

  function diagramView(diagram) {
    const frame = element('div', '', 'canvas workflow-diagram');
    frame.setAttribute('aria-label', 'Blue-Sky activity diagram');
    const links = svgElement('svg', { class: 'workflow-lines', 'aria-hidden': 'true' });
    frame.append(links);
    const ranks = diagram.steps.map(() => 0);
    for (let index = 0; index < ranks.length; index++) {
      for (const edge of diagram.edges.filter(edge => edge.from === index + 1)) {
        ranks[edge.to - 1] = Math.max(ranks[edge.to - 1], ranks[index] + 1);
      }
    }
    const rows = Array.from({ length: Math.max(...ranks) + 1 }, () => element('div', '', 'workflow-rank'));
    const nodes = diagram.steps.map((step, index) => {
      const node = element('div', '', 'workflow-step workflow-' + step.kind);
      if (step.role) node.append(element('small', step.role));
      node.append(element('strong', step.label));
      rows[ranks[index]].append(node);
      return node;
    });
    frame.append(...rows);
    function draw() {
      const bounds = frame.getBoundingClientRect();
      links.replaceChildren();
      for (const edge of diagram.edges) {
        const start = nodes[edge.from - 1].getBoundingClientRect();
        const end = nodes[edge.to - 1].getBoundingClientRect();
        const x1 = start.left + start.width / 2 - bounds.left;
        const y1 = start.bottom - bounds.top;
        const x2 = end.left + end.width / 2 - bounds.left;
        const y2 = end.top - bounds.top;
        const mid = (y1 + y2) / 2;
        links.append(svgElement('path', { d: 'M ' + x1 + ' ' + y1 + ' V ' + mid + ' H ' + x2 + ' V ' + y2 +
          ' M ' + (x2 - 4) + ' ' + (y2 - 5) + ' L ' + x2 + ' ' + y2 + ' L ' + (x2 + 4) + ' ' + (y2 - 5) }));
        if (edge.label) {
          const label = svgElement('text', { x: (x1 + x2) / 2 + 6, y: mid - 5, 'text-anchor': 'middle' });
          label.textContent = edge.label;
          links.append(label);
        }
      }
      renderOverview();
    }
    resize = new ResizeObserver(draw);
    resize.observe(frame);
    return frame;
  }

  function notes(title, items) {
    const section = element('section');
    section.append(element('h3', title));
    const list = element('ul');
    for (const item of items) list.append(element('li', item));
    section.append(list);
    return section;
  }

  function render() {
    const state = diagnosticState.workflow;
    workspace.hidden = !state;
    intake.hidden = !state || !!state.brief;
    capabilityWorkspace.hidden = !!state;
    resize?.disconnect();
    if (!state) {
      if (wasOpen) {
        promptField.placeholder = 'Describe the business you want to model.';
        renderOverview();
      }
      wasOpen = false;
      return false;
    }
    wasOpen = true;
    intake.textContent = question;
    promptField.placeholder = 'Describe the workflow or suggest a correction…';
    diagnosticSummary.hidden = true;
    rootForm.hidden = true;
    modelForm.hidden = true;
    workspace.replaceChildren();
    const header = element('div', '', 'workflow-top');
    const heading = element('h2', state.diagram?.title || 'Workflow Discovery');
    heading.id = 'workflow-title';
    header.append(heading);
    if (state.diagram) {
      const confirmed = state.confirmedRevision === state.revision;
      header.append(element('p', (confirmed ? 'Confirmed' : 'Draft') + ' · Revision ' + state.revision));
    }
    const lastReply = diagnosticState.turns.findLast(turn => turn.speaker === 'Athena');
    if (lastReply) header.append(element('p', lastReply.message, 'workflow-reply'));
    workspace.append(header);
    if (state.diagram) {
      workspace.append(diagramView(state.diagram));
      const detail = element('div', '', 'workflow-notes');
      if (state.diagram.exclusions.length) detail.append(notes('Out of scope', state.diagram.exclusions));
      if (state.diagram.openDecisions.length) detail.append(notes('Open decisions', state.diagram.openDecisions));
      workspace.append(detail);
      if (state.confirmedRevision !== state.revision) {
        const actions = element('div', '', 'workflow-actions');
        const confirm = element('button', 'Confirm workflow', 'primary');
        confirm.type = 'button';
        confirm.disabled = requesting;
        confirm.addEventListener('click', () => {
          if (requesting || diagnosticState.workflow !== state) return;
          if (saveDiagnostic({ ...diagnosticState, workflow: { ...state, confirmedRevision: state.revision } })) render();
        });
        actions.append(confirm);
        workspace.append(actions);
      }
    } else {
      byId('overview-viewport').replaceChildren();
      byId('overview-viewport').style.height = '';
    }
    if (diagnosticState.turns.length) {
      const history = element('details', '', 'workflow-notes');
      history.append(element('summary', 'Full conversation'));
      for (const turn of diagnosticState.turns) history.append(element('p', turn.speaker + ': ' + turn.message));
      workspace.append(history);
    }
    return true;
  }

  async function send() {
    const message = promptField.value.trim();
    if (!message || requesting) return;
    if (!accessField.value) {
      banner.textContent = 'Open Project and enter your AI access code. Your message is still here.';
      return;
    }

    const previous = diagnosticState;
    const state = previous.workflow;
    requesting = true;
    const pending = promptField.value;
    promptField.value = '';
    promptField.readOnly = true;
    byId('diagnostic-send').disabled = true;
    banner.textContent = 'Athena is reviewing your workflow…';
    let saved = false;
    try {
      const response = await fetch('/api/diagnostic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
        body: JSON.stringify({ phase: 'workflow', message, context: {
          brief: state.brief || message, turns: previous.turns, diagram: state.diagram
        } })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Athena could not complete the request.');
      if (typeof result.reply !== 'string' || !result.reply.trim()) throw new Error('Athena returned an empty response.');
      const diagram = result.workflow ? validateDiagram(result.workflow) : null;
      const changed = diagram && JSON.stringify(diagram) !== JSON.stringify(state.diagram);
      const workflow = { ...state, brief: state.brief || message,
        ...(changed ? { diagram, revision: state.revision + 1, confirmedRevision: null } : {}) };
      saved = saveDiagnostic({ ...previous, workflow, turns: [...previous.turns,
        { speaker: 'You', message }, { speaker: 'Athena', message: result.reply, phase: 'workflow' }] });
      if (saved) banner.textContent = '';
    } catch (error) {
      banner.textContent = error.message;
    } finally {
      requesting = false;
      if (!saved) promptField.value = pending;
      promptField.readOnly = false;
      byId('diagnostic-send').disabled = false;
      render();
    }
  }

  function validateSaved(state) {
    if (!state || typeof state.brief !== 'string' || !Number.isInteger(state.revision) || state.revision < 0 ||
        (state.confirmedRevision !== null && state.confirmedRevision !== state.revision) ||
        (state.diagram === null && state.revision !== 0)) {
      throw new Error('The saved workflow record is invalid.');
    }
    if (state.diagram !== null) validateDiagram(state.diagram);
  }

  window.athenaWorkflow = { render, send, validateSaved };
  render();
})();
