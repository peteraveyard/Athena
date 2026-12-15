/* Standalone exports are assembled locally from the selected use case. */
(() => {
  const encode = value => new TextEncoder().encode(value);
  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    return value >>> 0;
  });

  function zip(files) {
    const chunks = [], directory = [];
    let offset = 0, directoryLength = 0;
    for (const [path, value] of files) {
      const name = encode(path);
      const data = typeof value === 'string' ? encode(value) : value;
      let crc = 0xffffffff;
      for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
      crc = (crc ^ 0xffffffff) >>> 0;

      const local = new Uint8Array(30 + name.length);
      const view = new DataView(local.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 0x0800, true);
      view.setUint16(12, 33, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, data.length, true);
      view.setUint32(22, data.length, true);
      view.setUint16(26, name.length, true);
      local.set(name, 30);

      const entry = new Uint8Array(46 + name.length);
      const central = new DataView(entry.buffer);
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint16(8, 0x0800, true);
      central.setUint16(14, 33, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, data.length, true);
      central.setUint32(24, data.length, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, offset, true);
      entry.set(name, 46);
      chunks.push(local, data);
      directory.push(entry);
      offset += local.length + data.length;
      directoryLength += entry.length;
    }

    const footer = new Uint8Array(22);
    const ending = new DataView(footer.buffer);
    ending.setUint32(0, 0x06054b50, true);
    ending.setUint16(8, files.size, true);
    ending.setUint16(10, files.size, true);
    ending.setUint32(12, directoryLength, true);
    ending.setUint32(16, offset, true);
    return new Blob([...chunks, ...directory, footer], { type: 'application/zip' });
  }

  function html(title, diagrams) {
    const escape = text => String(text).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
    const css = `
body{margin:24px;font:15px system-ui,sans-serif;color:#172239;background:#fff}
section{margin:16px 0}h2,h3,h4,p{margin:0 0 10px}button,input{font:inherit}
.information-diagram-scroll{overflow:auto;background:#f8fafd;padding:8px 0}
.information-diagram-canvas{padding:16px 0}.information-classes{display:flex;align-items:flex-start;gap:96px;padding:0 24px}
.information-class{box-sizing:border-box;flex:0 0 230px;border:1px solid #52658a;background:#fff}
.information-class h4,.component-stereotype{text-align:center;padding:8px;margin:0;background:#e6edf8}
.information-class ul{margin:0;padding:10px 14px;list-style:none;border-top:1px solid #52658a;font:13px ui-monospace,monospace}
.information-associations,.messaging-sequence{display:block}.information-associations path,.messaging-sequence path,.messaging-sequence line{fill:none;stroke:#52658a;stroke-width:1.5}
.messaging-sequence rect{fill:#e6edf8;stroke:#52658a}.information-associations text,.messaging-sequence text{font:13px system-ui,sans-serif;fill:#172239;paint-order:stroke;stroke:#f8fafd;stroke-width:4px}
.mockup-preview{max-width:640px}.mockup-screen{display:grid;gap:var(--mockup-space,16px);border:1px solid var(--mockup-border,#aeb9cd);border-radius:var(--mockup-radius,8px);background:var(--mockup-background,#f3f4f6);color:var(--mockup-text,#172239);font-family:var(--mockup-font,system-ui,sans-serif);padding:var(--mockup-space,16px)}
.mockup-screen h4{grid-column:1/-1;margin:0;padding:var(--mockup-space,16px);background:var(--mockup-header,#263552);color:var(--mockup-header-text,#fff);border-radius:var(--mockup-radius,8px)}
.mockup-screen-summary,.mockup-screen-actions{min-width:0;padding:var(--mockup-space,16px);background:var(--mockup-panel,#fff);border-radius:var(--mockup-radius,8px)}
.mockup-screen dl{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;margin:0}.mockup-screen dd{margin:0;font-weight:650}
.mockup-screen input{display:block;box-sizing:border-box;width:100%;padding:8px;border:1px solid var(--mockup-border,#aeb9cd);border-radius:var(--mockup-radius,8px);background:var(--mockup-background,#f3f4f6);color:inherit}
.mockup-screen .primary{margin-top:10px;padding:8px;border:0;border-radius:var(--mockup-radius,8px);background:var(--mockup-accent,#532da2);color:var(--mockup-action-text,#fff)}
.mockup-feedback,.mockup-scenario-refs{margin-top:8px}.mockup-screen-split{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
`;
    return '<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + escape(title) + '</title><style>' + css + '</style><main><h1>' + escape(title) + '</h1>' +
      diagrams.map(({ heading, node }) => {
        node.querySelectorAll('select').forEach(select => select.closest('label')?.remove());
        node.querySelectorAll('input').forEach(input => input.setAttribute('value', input.value));
        node.querySelectorAll('[id]').forEach(item => {if(!item.id.startsWith('analyser-screen-')) item.removeAttribute('id');});
        return '<section>' + (heading ? '<h2>' + escape(heading) + '</h2>' : '') + node.outerHTML + '</section>';
      }).join('') + '</main></html>';
  }

  function summary(data, files) {
    const { useCase, capability, state, expansion, assessment, impactApproved, acceptanceApproved } = data;
    const output = ['# ' + useCase.name + ' — handover'];
    const section = (title, rows) => { if (rows.length) output.push('', '## ' + title, '', ...rows); };
    const bullets = values => values.map(value => '- ' + value);
    output.push('', 'Exported ' + data.exportedAt);
    if(data.versionInfo) output.push('', 'Requirements v'+data.versionInfo.number+' · '+data.versionInfo.at+' · '+data.versionInfo.note);
    section('Review questions and decisions',bullets((state.storyQuestions || []).map(q=>q.storyId+' · '+q.question+' — '+(q.answer || (q.deferred?'Deferred':'Open')))));
    if (useCase.subtitle && useCase.subtitle !== useCase.name) output.push('', useCase.subtitle);
    if (capability) output.push('', 'Capability: ' + capability.name);
    section('Problem and value', [
      state.brief,
      state.evaluation?.inaction && '**If we do nothing:** ' + state.evaluation.inaction,
      state.evaluation?.value && '**Value of the change:** ' + state.evaluation.value
    ].filter(Boolean));
    section('Review status', bullets([
      ...(state.enabledModels && !state.enabledModels.includes('workflow')?[]:[
      'Blue-Sky workflow: ' + (state.diagram && state.confirmedRevision === state.revision ? 'Confirmed' : 'Draft or missing'),
      'Expanded workflow: ' + (expansion?.verified ? 'Verified' : 'Draft or missing'),
      'Scenario Triage: ' + (state.triage?.confirmed && state.triage.workflowRevision === state.revision ? 'Confirmed' : 'Pending'),
      ]),
      'Acceptance criteria: ' + (acceptanceApproved ? 'Approved' : 'Pending'),
      'Impact assessment: ' + (impactApproved ? 'Approved' : 'Pending')
    ]));
    if (state.manualStories?.length) section('Manually added User Stories', bullets(state.manualStories.map(s =>
      s.id+' · As the '+s.actor.replace(/^the\s+/i,'')+', I want '+s.need+', so that I '+s.benefit.replace(/^(so that )?I\s+/i,''))));
    if(state.storyCriteria) section('Story acceptance criteria',[
      ...(state.storyCriteria.stale?['Earlier version — review required']:[]),
      ...state.storyCriteria.items.flatMap(c=>['### '+c.id+' · '+c.title+' ('+c.storyIds.join(', ')+')','','Given '+c.given,'','When '+c.when,'','Then '+c.then,''])
    ]);
    if(state.nfrText) section('Non-functional requirements',[state.nfrText]);
    if(state.rulesText) section('Additional business rules',[state.rulesText]);
    section('Impact assessment checklist', bullets(assessment.map(item => item.title + ' — ' +
      (item.status === 'not-applicable' ? 'Not applicable' : item.status === 'approved' ? 'Approved' : 'Pending') +
      (item.available ? '' : ' · No saved model'))));
    if (state.triage?.scenarios.length) section('Scenarios', state.triage.scenarios.flatMap(item => [
      '### ' + item.id + ' · ' + item.title,
      '', (item.disposition === 'excluded' ? 'Declined' : 'Retained') + ' · ' + item.pathType,
      '', '**Condition:** ' + item.condition, '', '**Outcome:** ' + item.outcome,
      ...(item.question ? ['', '**Question:** ' + item.question] : []),
      ...(item.answer ? ['', '**Decision:** ' + item.answer] : []),
      ...(item.amendment ? ['', '**Suggested amendment:** ' + item.amendment] : []), ''
    ]));
    if (expansion) {
      section('Business rules', bullets(expansion.rules.map((rule, index) =>
        'BR-' + String(index + 1).padStart(2, '0') + ' · ' + rule.statement + ' (' + rule.scenarioId + ' · ' + rule.source + ')')));
      const source = [expansion.source, expansion.criteria];
      if (expansion.handoffEdited) source.push(expansion.workflow.steps, expansion.workflow.edges);
      const decisions = state.acceptanceReview?.source === JSON.stringify(source) ? state.acceptanceReview.decisions : [];
      section('Acceptance criteria', expansion.criteria.flatMap(item => {
        const decision = decisions.find(review => review.scenarioId === item.scenarioId);
        return ['### ' + item.scenarioId, '', '**Given** ' + item.given, '', '**When** ' + item.when,
          '', '**Then** ' + item.then, '', '**Review:** ' + (decision?.status ?? 'pending') +
          (decision?.reason ? ' · ' + decision.reason : ''), ''];
      }));
    }
    const questions = [...(expansion?.workflow.openDecisions ?? state.diagram?.openDecisions ?? [])];
    for (const view of ['information', 'component', 'messaging']) {
      for (const question of state[view + 'Model']?.openQuestions ?? []) questions.push(view + ' · ' + question);
    }
    if (state.mockupDraft?.openQuestion) questions.push('Mockup · ' + state.mockupDraft.openQuestion);
    section('Open questions', bullets([...new Set(questions)]));
    section('Out of scope', bullets(expansion?.workflow.exclusions ?? state.diagram?.exclusions ?? []));
    section('Files', bullets([...files.keys()].map(path => '[' + path + '](' + path + ')')));
    return output.join('\n') + '\n';
  }

  function packageUseCase(data, diagrams) {
    const { useCase, state, expansion } = data;
    const files = new Map();
    const title = useCase.name;
    const exportedAt = new Date().toISOString();
    if (state.diagram) files.set('diagrams/blue-sky-workflow.svg', diagrams.workflow(state.diagram, 'blueSky'));
    if (expansion?.workflow) files.set('diagrams/expanded-workflow.svg', diagrams.workflow(expansion.workflow, 'expanded'));
    else if (state.expansion?.workflow) {
      files.set('diagrams/previous-expanded-workflow.svg', diagrams.workflow(state.expansion.workflow, 'expanded'));
    }
    for (const model of ['information', 'component']) {
      if (state[model + 'Model']) files.set('diagrams/' + model + '.html',
        html(title + ' — ' + model, [{ node: diagrams[model](state[model + 'Model']) }]));
    }
    if (state.messagingModel?.flows.length) files.set('diagrams/messaging.html', html(title + ' — messaging',
      state.messagingModel.flows.map(flow => ({ heading: flow.title,
        node: diagrams.messaging({ ...state.messagingModel, flows: [flow] }) }))));
    if (state.mockupDraft?.states.length) files.set('diagrams/mockup.html', html(title + ' — mockup',
      state.mockupDraft.spectrum ? [{heading:'',node:diagrams.mockup(state.mockupDraft)}] :
      state.mockupDraft.states.map(screen => ({ heading: screen.title,
        node: diagrams.mockup({ ...state.mockupDraft, states: [screen] }) }))));
    const reference = state.mockupStyleReference?.dataUrl;
    if (reference?.startsWith('data:image/jpeg;base64,')) {
      files.set('diagrams/mockup-style-reference.jpg',
        Uint8Array.from(atob(reference.split(',')[1]), character => character.charCodeAt(0)));
    }
    files.set('use-case.json', JSON.stringify({ ...data, format: 'obsidian-athena-use-case-handover',
      version: 1, exportedAt }, null, 2));
    files.set('handover.md', summary({ ...data, exportedAt }, files));
    return files;
  }

  function download(data, diagrams) {
    downloadFiles(data.useCase.name+(data.versionInfo?'-v'+data.versionInfo.number:''), packageUseCase(data, diagrams));
  }

  function downloadFiles(name, files) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'use-case';
    const url = URL.createObjectURL(zip(files));
    const link = document.createElement('a');
    link.href = url;
    link.download = slug + '-handover.zip';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.athenaHandover = { download, downloadFiles };
})();
