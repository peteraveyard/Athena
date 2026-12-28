import { workflowIssue } from './workflow-integrity.js';

(() => {
  const workspace = byId('workflow-workspace');
  const intake = byId('workflow-intake');
  const capabilityWorkspace = byId('capability-workspace');
  const question = 'Briefly describe the workflow you want to change. What starts it, who is involved, and what should happen by the end?';
  const namespace = 'http://www.w3.org/2000/svg';
  let resize;
  const pendingArea = byId('pending-area');
  const areaButtons = [...byId('project-areas').querySelectorAll('button[data-area]')];
  const inputDrafts = new Map();
  let activeArea = null;
  let showUseCaseDiagram = false;
  let relatedView = 'workflow';
  let modelStatus = '';
  let editingWorkflow = false;
  const modelViews = ['information', 'component', 'messaging'];
  const modelTitles = { information: 'Information Model', component: 'Component Model', messaging: 'Messaging Model' };
  let styleReferenceMessage = '';
  const designModels=new Map([['gpt-5.4-mini','GPT-5.4 mini'],['gpt-5.4','GPT-5.4'],['gpt-5.5','GPT-5.5'],['gpt-4.1-mini','GPT-4.1 mini (legacy)']]);
  const designChoices=new Map(),previousDesigns=new Map();
  function designModel(state){
    const current=designChoices.get(selectedProblem()?.id) || state.mockupDraft?.modelId;
    return designModels.has(current)?current:'gpt-5.4-mini';
  }
  function designLabel(draft){return designModels.get(draft?.modelId) || 'Earlier draft';}

  let useCaseCapabilityId = null;
  let triageOpen = false;
  let expandingWorkflow = false;
  let syncingWorkflowModels = false;
  let expansionStatus = '';

  const emptyProblem = { brief: '', revision: 0, diagram: null, confirmedRevision: null, turns: [] };
  const picker = byId('problem-picker');
  const itemRow = byId('problem-items');
  const nameDialog = byId('new-problem-dialog');
  const nameInput = byId('new-problem-name');
  const nameError = byId('new-problem-error');

  function problemItems(state = diagnosticState) {
    if (state.problemSituations) return state.problemSituations;
    const old = state.problemSituation;
    return old ? [{ id: 'legacy', name: old.diagram?.title || 'Problem situation 1', state: old }] : [];
  }

  function selectedProblem() {
    const items = problemItems();
    return items.find(item => item.id === diagnosticState.activeProblemId) ?? items[0];
  }

  function problemState() {
    return selectedProblem()?.state ?? emptyProblem;
  }

  function saveItems(items, id, base = diagnosticState) {
    const { problemSituation, ...rest } = base;
    return saveDiagnostic({ ...rest, problemSituations: items, activeProblemId: id });
  }

  function saveProblem(state, base = diagnosticState) {
    const current = selectedProblem();
    const items = problemItems(base);
    if (!current) {
      const id = crypto.randomUUID();
      return saveItems([...items, { id, name: state.diagram?.title || 'Problem situation 1', state }], id, base);
    }
    return saveItems(items.map(item => item.id === current.id ? { ...item, state } : item), current.id, base);
  }

  // Only the capability and workflow editors use the original editing requests.
  let promptView = null;
  const screenTurns = new Map();
  const screenStatus = new Map();
  const pendingPrompts = new Set();
  function showPrompt(screen, native=false, hint='') {
    const key = JSON.stringify([activeProject().id,activeArea,
      activeArea==='problem' ? (showUseCaseDiagram ? useCaseCapabilityId : selectedProblem()?.id) : null,screen]);
    if (promptView?.key!==key) {
      toggleTasks(false);
      if (promptView) inputDrafts.set(promptView.key,promptField.value);
      promptField.value=inputDrafts.get(key) || '';
    }
    promptView={key,screen,native};
    promptForm.hidden=false;
    promptField.rows=4;
    if (!native) promptField.placeholder=hint || 'Ask about this screen or suggest a change…';
    byId('view-answer').textContent = screenStatus.get(key) || '';
    if (!native) renderConversation(screenTurns.get(key));
    else if (screen === 'workflow') {
      const state = problemState();
      const turns = state.turns ?? [];
      // Retain saved transcript verbatim, but never present an obsolete
      // permission question as a blocking decision when reopening a case.
      if (offeredTriage(state) && turns.at(-1).message !== triageOffer) {
        renderConversation([...turns, { speaker:'Athena', message:discoveryGuide(state).reply }]);
      } else renderConversation(turns);
      showDiscoveryAction(state);
    }
  }
  promptForm.addEventListener('submit',async event=>{
    if (!promptView || promptView.native) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const {key,screen}=promptView;
    const message=promptField.value.trim();
    if (requesting || pendingPrompts.has(key)) return;
    if (!message) { byId('view-answer').textContent='Type a question or describe the change you want.'; return; }
    const reply=text=>{
      screenStatus.set(key,text);
      if (promptView?.key===key) byId('view-answer').textContent=text;
    };
    if(screen==='mockup' && /^(?:please\s+)?(?:rebuild|regenerate|redraw|recreate|refresh|build)\b/i.test(message)){
      reply('');
      promptField.value='';
      if(!await buildMockup(problemState(),message)) promptField.value=message;
      return;
    }
    if (screen==='report:mockup' && window.reportModels.command?.(message)) {
      reply('');
      return;
    }
    if (!accessField.value) {reply('Enter your AI access code in Project settings. Your message is still here.');return;}
    const fields=[...pendingArea.querySelectorAll('textarea,select,input:not([type=password])')]
      .filter(n=>n.getClientRects().length && (!['checkbox','radio'].includes(n.type)||n.checked))
      .map(n=>[n.closest('label')?.firstChild?.textContent?.trim() || n.placeholder || n.type,n.value])
      .slice(0,80);
    const context={screen, ...(activeArea==='problem' && !showUseCaseDiagram && selectedProblem()?.type!=='Reporting' ?
      {selectedModels:problemState().enabledModels ?? defaults,...storyContext(problemState())}:{}), useCase:showUseCaseDiagram ? null : useCaseName(selectedProblem()),
      visibleText:pendingArea.innerText.slice(0,24000), fields:JSON.stringify(fields).slice(0,16000),
      previousReply:screenTurns.get(key)?.at(-1)?.message.slice(0,3000)};
    pendingPrompts.add(key);
    reply('Athena is reviewing this screen…');
    promptField.value='';
    try {
      const result=await askAthena({method:'POST',
        headers:{'Content-Type':'application/json','X-Athena-Access-Code':accessField.value},
        body:JSON.stringify({phase:'screen-guidance',message,context})});
      const turns = [...(screenTurns.get(key) ?? []), {speaker:'You',message}, {speaker:'Athena',message:result.reply}];
      screenTurns.set(key,turns);
      reply('');
      if (promptView?.key===key) {
        renderConversation(turns);
        revealConversation();
      }
    } catch (error) {
      reply(error.message);
      if (promptView?.key===key) {if (!promptField.value) promptField.value=message;}
      else if (!inputDrafts.get(key)) inputDrafts.set(key,message);
    } finally {pendingPrompts.delete(key);}
  },true);

  function useCaseName(item) {
    if (!item) return 'Use case';
    return item.useCaseName ?? (/^dining payment with discount voucher redemption$/i.test(item.name.trim())
      ? 'Redeem Voucher' : item.name);
  }

  function diagramParent() {
    if (!showUseCaseDiagram || !useCaseCapabilityId) return;
    return window.athenaProjects.rootCanvasCapabilities().find(item => item.id === useCaseCapabilityId);
  }

  function visibleCases() {
    return problemItems().filter(item => !showUseCaseDiagram || !useCaseCapabilityId ||
      item.state.capabilityAssignment?.id === useCaseCapabilityId);
  }

  function manualStories(item) {
    const state = item.state;
    return state.reporting?.requirements?.stories.filter(s=>s.manual) ?? state.manualStories ?? [];
  }

  const storyDialog = byId('story-dialog');
  function showStories() {
    const item = selectedProblem();
    if (!item || showUseCaseDiagram) return;
    storyDialog.replaceChildren();
    storyDialog.append(element('h2','User Stories · '+useCaseName(item)));
    const rows = item.state.reporting?.requirements?.stories ?? manualStories(item);
    for (const story of rows) {
      const card = element('article');
      card.append(element('strong',story.id+(story.manual?' · Manual':'')+(story.include===false?' · Excluded':'')),
        element('p','As the '+story.actor+', I want '+story.need+', so that I '+story.benefit));
      if (story.manual) {
        const edit = element('button','Edit');
        edit.onclick = ()=>editManualStory(story);
        card.append(edit,deleteStoryButton(story));
      }
      storyDialog.append(card);
    }
    const close = element('button','Close');
    close.onclick = ()=>storyDialog.close();
    storyDialog.append(close);
    if (!storyDialog.open) storyDialog.showModal();
  }
  function deleteStoryButton(story) {
    const button=element('button','Delete story');
    button.type='button';
    button.style.cssText='margin-left:12px;color:#922738;background:white';
    button.disabled=requesting;
    button.onclick=()=>{
      const item=selectedProblem();
      if(!item || requesting || !story.manual || !allStories(item).includes(story) ||
         document.querySelector('#reports form[inert]')) {
        alert('Reopen User Stories after the current update finishes.');
        return;
      }
      const id=story.id;
      const slot='case-'+item.id;
      const ticket=diagnosticState.jiraTickets?.[slot]?.[id];
      const recorded=ticket || diagnosticState.handovers?.[slot]?.['story-'+id] ||
        versions(item).some(entry=>allStories(entry.data).some(row=>row.id===id));
      const warning=recorded?'Saved versions and handover records will remain. Any Jira ticket will stay in Jira.':'';
      if(!confirm(['Delete '+id+' from '+useCaseName(item)+'?',storyText(story),
        'This removes its review questions and unlinks its acceptance criteria. Review the remaining criteria and impact assessment again.',warning].filter(Boolean).join('\n\n'))) return;
      const next=structuredClone(item.state);
      const draft=next.reporting?.requirements;
      const stories=draft?.stories ?? next.manualStories;
      stories.splice(stories.findIndex(row=>row.id===id),1);
      if(!recorded && !next.reporting && id==='US-'+String(next.manualSerial).padStart(3,'0')) next.manualSerial--;
      if(next.storyQuestions) next.storyQuestions=next.storyQuestions.filter(q=>q.storyId!==id);
      if(next.storyCriteria){
        const items=next.storyCriteria.items.map(c=>({...c,storyIds:c.storyIds.filter(key=>key!==id)}))
          .filter(c=>c.storyIds.length);
        if(items.length) next.storyCriteria={...next.storyCriteria,items,source:'',approved:false};
        else delete next.storyCriteria;
      }
      if(draft){
        delete draft.approval;
        delete draft.approver;
        delete next.reporting.modelView;
        draft.editingRevision=true;
        next.reporting.page='stories';
      }
      if(next.impactAssessment) next.impactAssessment.approved=false;
      if(!saveProblem(next)){alert('Could not save the deletion. Please retry.');return;}
      const reopen=storyDialog.open;
      render();
      if(reopen) showStories();
      banner.textContent=id+' deleted from '+useCaseName(item)+'.';
    };
    return button;
  }
  function editManualStory(previous) {
    const item = selectedProblem();
    if (!item || showUseCaseDiagram || requesting) return;
    const report = item.state.reporting;
    const draft = report?.requirements;
    storyDialog.replaceChildren();
    const form = element('form');
    storyDialog.append(form);
    form.append(element('h2',previous?'Edit User Story':'Add User Story'),element('p',useCaseName(item)));
    const roles = (report?.actors || '').split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean);
    const fields = {};
    for (const [key,title,hint] of [['actor','As the','Restaurant Manager'],['need','I want','to see monthly covers by waiter'],['benefit','So that I','can plan staffing levels']]) {
      const label = element('label',title);
      const box = element(key==='actor'?'input':'textarea');
      box.required = true;
      box.placeholder = report ? hint : ({actor:'Role',need:'to achieve an outcome',benefit:'can realise a benefit'})[key];
      box.value = previous?.[key] ?? (key==='actor' && roles.length===1 ? roles[0] : '');
      box.oninput = ()=>box.setCustomValidity(box.value.trim()?'':'Enter a value.');
      fields[key] = box;
      label.append(box);
      form.append(label);
    }
    if (draft?.approval) form.append(element('p','Saving starts a new draft. The finalised revision stays in history.'));
    const error = element('p');
    error.setAttribute('role','alert');
    const cancel = element('button','Cancel');
    cancel.type = 'button';
    cancel.onclick = ()=>storyDialog.close();
    const submit = element('button','Save User Story','primary');
    submit.type = 'submit';
    form.append(error,cancel,submit);
    form.onsubmit = event=>{
      event.preventDefault();
      const current = selectedProblem();
      if (current?.id!==item.id || requesting || document.querySelector('#reports form[inert]')) {
        error.textContent='Wait for the current request to finish and reopen this editor.';
        return;
      }
      const values = Object.fromEntries(Object.entries(fields).map(([key,box])=>[key,box.value.trim()]));
      if (Object.values(values).some(v=>!v)) {error.textContent='Complete all three fields.';return;}
      const next = structuredClone(current.state);
      const requirements = next.reporting?.requirements;
      const stories = requirements?.stories ?? (next.manualStories ??= []);
      if (previous) {
        const target = stories.find(s=>s.id===previous.id && s.manual);
        if (!target) {error.textContent='This story has changed. Reopen the editor.';return;}
        if (Object.keys(values).every(k=>values[k]===target[k])) {storyDialog.close();return;}
        Object.assign(target,values);
      } else {
        const id = 'US-'+String((next.manualSerial || 0)+1).padStart(3,'0');
        next.manualSerial = (next.manualSerial || 0)+1;
        stories.push({id,...values,manual:true,include:true,rules:[],sources:[],inference:''});
      }
      if (requirements) {
        delete requirements.approval;
        delete requirements.approver;
        delete next.reporting.modelView;
        requirements.editingRevision = true;
        if (['stories','rules','approval','summary'].includes(next.reporting.page)) next.reporting.page='stories';
      }
      if(next.impactAssessment) next.impactAssessment.approved=false;
      if (!saveProblem(next)) {error.textContent='Could not save the story. Please retry.';return;}
      storyDialog.close();
      render();
      banner.textContent = previous?'User Story updated.':'User Story added to '+useCaseName(item)+'.';
    };
    if (!storyDialog.open) storyDialog.showModal();
    fields.actor.focus();
  }
  byId('add-story').onclick = ()=>editManualStory();
  byId('view-stories').onclick = showStories;

  function allStories(item) {
    return item.state.reporting?.requirements?.stories ?? item.state.manualStories ?? [];
  }

  function storyVersion(s,state) {
    const fields=[s.actor,s.need,s.benefit,s.sources,s.rules?.map(r=>[r.question,r.answer])];
    const review=decisions(state).filter(q=>q.storyId===s.id);
    if(review.length) fields.push(review);
    return JSON.stringify(fields);
  }

  // Store the version of each exported story, independently of approvals and Jira keys.
  function recordExport(id,ids,format) {
    const item=problemItems().find(i=>i.id===id);
    if(!item) return false;
    const slot='case-'+id;
    const saved=diagnosticState.handovers || {};
    const at=new Date().toISOString();
    const entries={...saved[slot],last:{at,format}};
    for(const s of allStories(item)) {
      if(s.include!==false && (!ids || ids.includes(s.id)))
        entries['story-'+s.id]={at,format,version:storyVersion(s,item.state)};
    }
    if(!saveDiagnostic({...diagnosticState,handovers:{...saved,[slot]:entries}})) return false;
    renderItems(activeArea==='problem');
    return true;
  }

  function delivery(item) {
    const slot='case-'+item.id;
    const saved=diagnosticState.handovers?.[slot] || {};
    const jira=diagnosticState.jiraTickets?.[slot] || {};
    const rows=allStories(item).map(s=>{
      const ticket=jira[s.id];
      const event=saved['story-'+s.id] || (ticket?.sent && {at:ticket.sent,format:'Jira CSV'});
      const status=s.include===false?'Excluded':!event?'In progress':
        event.version && event.version!==storyVersion(s,item.state)?'Changed since handover':'Handed over';
      return {s,status,event,key:ticket?.key};
    });
    const included=rows.filter(r=>r.status!=='Excluded');
    const done=included.filter(r=>r.status==='Handed over').length;
    const last=saved.last || Object.values(jira).some(t=>t.sent);
    const status=done && done===included.length?'Handed over':done?'Part handed over':
      included.some(r=>r.event)?'Changed since handover':last?(included.length?'Part handed over':'Handed over'):'In progress';
    return {rows,status};
  }

  function badge(status) {
    const tone=status==='Handed over'?'sent':status==='In progress'||status==='Excluded'?'neutral':'changed';
    return element('span',status,'delivery '+tone);
  }

  function dashboard() {
    const host=element('div','','story-dashboard');
    pendingArea.append(host);
    const items=problemItems();
    const rows=items.flatMap(item=>{
      const capability=assignedCapability(item.state)?.name || 'Unassigned';
      return delivery(item).rows.map(row=>({...row,item,capability}));
    });
    host.append(element('h2','User Stories'),element('p',activeProject().name+' · '+items.length+' use cases'));
    const filters=element('div','','story-filters');
    const search=element('input');
    search.type='search';
    search.placeholder='Search stories, use cases, capabilities or Jira keys';
    search.setAttribute('aria-label',search.placeholder);
    const scroll=element('div','','story-scroll');
    const table=element('table');
    const head=table.createTHead().insertRow();
    for(const name of ['User Story','Parent use case','Status','Last handover','Jira key']) head.append(element('th',name));
    const body=table.createTBody();
    const note=element('p');
    note.setAttribute('role','status');
    scroll.append(table);
    host.append(filters,search,scroll,note,element('small','Handover records a Jira CSV or impact assessment ZIP export. Changed stories need a new export. Older ZIP downloads were not recorded.'));
    let selected='All';
    function draw() {
      const query=search.value.trim().toLowerCase();
      body.replaceChildren();
      for(const b of filters.children) b.setAttribute('aria-pressed',String(b.dataset.filter===selected));
      for(const {s,status,event,key,item,capability} of rows) {
        if(selected!=='All' && selected!==status) continue;
        const story='As the '+s.actor+', I want '+s.need+', so that I '+s.benefit;
        const name=useCaseName(item);
        if(![story,s.id,name,capability,key,item.id].join(' ').toLowerCase().includes(query)) continue;
        const tr=body.insertRow();
        tr.insertCell().append(element('strong',s.id),element('div',story));
        const link=taskAction(name,()=>{
          if(requesting) return;
          activeArea='problem';
          showUseCaseDiagram=true;
          useCaseCapabilityId=null;
          selectProblem(item.id);
        });
        tr.insertCell().append(link,element('small',capability));
        tr.insertCell().append(badge(status));
        const date=tr.insertCell();
        if(event) date.append(element('span',new Date(event.at).toLocaleDateString('en-GB')),element('small',event.format));
        else date.textContent='—';
        tr.insertCell().textContent=key || '—';
      }
      note.textContent=!rows.length?'No User Stories yet. Add a story to a use case to see it here.':
        body.rows.length?'Showing '+body.rows.length+' of '+rows.length+' stories':'No matching stories.';
    }
    for(const label of ['All','In progress','Handed over','Changed since handover','Excluded']) {
      const count=label==='All'?rows.length:rows.filter(r=>r.status===label).length;
      if(!count && ['Excluded','Changed since handover'].includes(label)) continue;
      const button=element('button');
      button.dataset.filter=label;
      button.append(element('strong',String(count)),label);
      button.onclick=()=>{selected=label;draw();};
      filters.append(button);
    }
    search.oninput=draw;
    draw();
  }

  function renderItems(isProblem) {
    const active = isProblem && !showUseCaseDiagram && selectedProblem();
    const count = active ? (active.state.reporting?.requirements?.stories ?? manualStories(active)).length : 0;
    byId('add-story').hidden = !active;
    byId('add-story').disabled = requesting;
    byId('view-stories').hidden = !count;
    byId('view-stories').textContent = 'User Stories ('+count+')';
    byId('reporting-open').hidden = !diagnosticState.reporting;
    byId('case-delete').hidden = !isProblem || showUseCaseDiagram || !selectedProblem();
    itemRow.hidden = !isProblem;
    if (!isProblem) return;
    const items = visibleCases();
    const selected = selectedProblem()?.id;
    picker.replaceChildren(...items.map(item => {
      const link = element('button', useCaseName(item));
      const status=delivery(item).status;
      if(!showUseCaseDiagram && status!=='In progress') link.append(badge(status));
      link.type = 'button';
      link.disabled = requesting;
      if (item.id === selected) link.setAttribute('aria-current', 'true');
      link.addEventListener('click', () => selectProblem(item.id));
      return link;
    }));
    byId('new-problem').disabled = requesting;
  }

  function capabilityStarted() {
    return Boolean(diagnosticState.root || diagnosticState.turns.length ||
      diagnosticState.draft?.length || window.athenaProjects?.rootCanvasCapabilities().length);
  }

  function problemStarted() {
    return problemItems().some(({ state }) => Boolean(state.brief || state.diagram || state.evaluation || state.turns?.length));
  }

  function updateNavigation() {
    for (const button of areaButtons) {
      const area = button.dataset.area;
      const started = area === 'dashboard' ? problemItems().some(i=>allStories(i).length) : area === 'capability' ? capabilityStarted() : area === 'problem' && problemStarted();
      button.dataset.started = String(started);
      button.setAttribute('aria-description', started ? 'Started' : 'No saved work');
      button.setAttribute('aria-pressed', String(activeArea === area));
    }
  }

  function resetProject() {
    designChoices.clear();previousDesigns.clear();
    inputDrafts.clear();
    screenTurns.clear();
    screenStatus.clear();
    toggleTasks(false);
    promptView=null;
    editingWorkflow = false;
    relatedView = 'workflow';
    modelStatus = '';
    styleReferenceMessage = '';
    showUseCaseDiagram = false;
    useCaseCapabilityId = null;
    expansionStatus = '';
    const state = problemState();
    triageOpen = !!state.triage && !currentExpansion(state);
    activeArea = problemItems().length ? 'problem' : 'capability';
  }

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content) node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function svgElement(tag, attributes = {}) {
    const node = document.createElementNS(namespace, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  // A re-serialised copy (different property order or whitespace) is not a new revision.
  function sameWorkflow(a, b) {
    if (!b) return false;
    const key = diagram => JSON.stringify([(diagram.title ?? '').trim(),
      diagram.steps.map(s => [s.kind, (s.role ?? '').trim(), s.label.trim()]),
      diagram.edges.map(e => [e.from, e.to, (e.label ?? '').trim()]),
      (diagram.exclusions ?? []).map(v => v.trim()), diagram.openDecisions.map(v => v.trim())]);
    return key(a) === key(b);
  }

  function validateDiagram(diagram, maxSteps = 12, maxEdges = 36) {
    const { title, steps, edges, exclusions, openDecisions } = diagram ?? {};
    if (typeof title !== 'string' || !title.trim() || !Array.isArray(steps) ||
        steps.length < 4 || steps.length > maxSteps ||
        !steps.every(step => typeof step?.label === 'string' && step.label.trim() &&
          typeof step.role === 'string' && ['activity', 'decision', 'outcome'].includes(step.kind)) ||
        !Array.isArray(edges) || edges.length > maxEdges ||
        !edges.every(edge => Number.isInteger(edge?.from) && Number.isInteger(edge.to) &&
          edge.from >= 1 && edge.to > edge.from && edge.to <= steps.length && typeof edge.label === 'string') ||
        !steps.slice(1).every((_, index) => edges.some(edge => edge.to === index + 2)) ||
        ![exclusions, openDecisions].every(items => Array.isArray(items) && items.every(item => typeof item === 'string'))) {
      throw new Error('Athena returned an incomplete diagram. Your last message was restored so you can retry.');
    }
    return diagram;
  }

  function withBoundaryNodes(diagram) {
    const { steps, edges } = diagram;
    const nodes = [{ kind: 'start', label: 'Start' }, ...steps];
    const links = [{ from: 1, to: 2, label: '' }, ...edges.map(edge =>
      ({ ...edge, from: edge.from + 1, to: edge.to + 1 }))];
    const outgoing = new Set(edges.map(edge => edge.from));
    steps.forEach((_, index) => {
      if (outgoing.has(index + 1)) return;
      nodes.push({ kind: 'end', label: 'End', layoutKey: 'end:' + index });
      links.push({ from: index + 2, to: nodes.length, label: '' });
    });
    return { steps: nodes, edges: links };
  }

  // Only bare navigation questions are local. A question about a particular step
  // (e.g. "What happens next if payment fails?") still needs the analyst.
  function asksForNextStep(message) {
    const words = decisionKey(message.replace(/[’']/g, ''))
      .replace(/^(?:(?:ok|okay|right|great|thanks|thank you|so|and|athena|please|now) +)*/, '')
      .replace(/^(?:can|could|would) you (?:please )?(?:tell me |explain |suggest |advise )/, '')
      .replace(/^(?:(?:i|we)(?:ve)? )?(?:have )?(?:now )?(?:confirmed|approved|completed) (?:the |my |this )?(?:blue sky |bluesky )?(?:scenario|workflow|diagram|happy path) (?:so |and |now )*/, '')
      .replace(/(?: and why| please| now| athena| in the obsidian method| in this method)+$/, '');
    return [
      /^(?:what|whats|what is|what would be|what should be) (?:the |our |my )?next(?: (?:step|stage|phase|task|action|steps))?$/,
      /^what (?:should|do|can|shall|would) (?:we|i|you) do (?:next|now)$/,
      /^what (?:happens|comes) (?:next|now)$/,
      /^where (?:do|should|can) (?:we|i) (?:go|start) (?:now|next|from here)$/,
      /^how (?:do|should|can) (?:we|i) (?:proceed|continue|move forward)$/,
      /^next(?: step| stage| steps)?$/
    ].some(pattern => pattern.test(words));
  }

  const triageOffer = 'Next is Scenario Triage. I’ll draft the scenarios from your confirmed workflow, including what can go wrong. Select Start Scenario Triage or reply “Go ahead”.';

  // Recover offers stored by earlier releases, including the old permission
  // loop. This recognises an invitation, not an approval of the workflow.
  function offeredTriage(state) {
    const last = state.turns?.at(-1);
    if (last?.speaker !== 'Athena' || !last.message || state.triage || !state.diagram) return false;
    if (last.message === triageOffer) return true;
    const questions = last.message.match(/[^.!?\n]+\?/g) ?? [];
    if (!questions.length) return /\b(?:select|click|press) (?:the )?start scenario triage\b/i.test(last.message);
    if (questions.length !== 1 || !last.message.trim().endsWith('?')) return false;
    const question = decisionKey(questions[0]);
    return /^(?:does (?:that|this) sound (?:good|right|ok|okay) (?:for|to)|(?:would you like (?:me |us )?to|shall (?:i|we)|can (?:i|we)|are you ready (?:for|to))) (?:(?:start|begin|proceed with|move on to|starting|beginning|proceeding with) (?:the )?)?scenario triage(?: now)?$/.test(question);
  }

  function requestsTriage(message, state) {
    const reply = decisionKey(message.replace(/[’']/g, ''));
    // A short answer only belongs to the immediately preceding offer, never
    // an unrelated question about a business rule or approval of an edit.
    if (offeredTriage(state) &&
        /^(?:(?:yes|ok|okay|sure|please) )?(?:yes|ok|okay|sure|go ahead|go for it|please do|proceed|start|continue|do it|lets go|lets do it|lets start|that sounds good|sounds good)(?: please| now| it does)?$/.test(reply)) return true;
    const words = reply
      .replace(/^(?:(?:ok|okay|yes|right|great|thanks|thank you|athena|please|now|so|then|and|just|fine|go ahead and|go ahead|as requested) +)*/, '')
      .replace(/^(?:can|could|would|will|shall) (?:you|we) (?:please )?/, '')
      .replace(/^(?:lets|let us|we can|i want (?:you )?to|i would like (?:you )?to|id like (?:you )?to|im|i am|we are|were) /, '')
      .replace(/^(?:please |now |just |go ahead and )+/, '')
      .replace(/(?: please| now| for me| for us| for (?:this|the|my|our) (?:workflow|use case|diagram))+$/, '');
    if (/\b(?:triage|triaging)\b/.test(words)) {
      const task = words.replace(/^(?:start|begin|run|do|perform|carry out|undertake|initiate|commence|launch|kick off|proceed (?:with|to)|move (?:on )?to|go (?:ahead with|to)|continue (?:with|to)|ready (?:for|to start)|start the process of|begin the process of) /, '');
      if (/^(?:the )?(?:scenarios? triage|scenario triaging|triage (?:the )?scenarios|(?:scenario )?triage(?: process| stage| phase)?)$/.test(task) &&
          (task !== words || task.includes('scenario') || offeredTriage(state))) return true;
    }
    return /^(?:generate|suggest|draft|identify|propose|show|list|give|create|produce|come up with) (?:me |us )?(?:(?:the|a|an|initial|possible|candidate|list of|set of|some|first|draft|potential|all|relevant|alternative|exception) )*(?:scenarios|scenario list|scenario backlog|exceptions|alternative paths)$/.test(words) ||
      /^(?:what|which) (?:other |possible )?(?:scenarios|exceptions) (?:are there|should (?:we|i) (?:review|consider|test|include)|can you (?:suggest|identify))$/.test(words);
  }

  // Only an instruction to apply the reviewed scenarios belongs to expansion.
  // Leave specific edits (e.g. rename a step), questions and conditions alone.
  function requestsExpansion(message) {
    const words = decisionKey(message.replace(/[’']/g, ''))
      .replace(/^(?:(?:ok|okay|yes|no|right|thanks|athena|please|now|so|then|and|just|go ahead and|go ahead) +)*/, '')
      .replace(/^(?:(?:can|could|would|will) you|lets|i want you to|i would like you to|id like you to) /, '')
      .replace(/^(?:please |now |just |go ahead and )+/, '')
      .replace(/(?: please| now| for me| for us)+$/, '');
    const diagram = '(?:(?:the|my|our|this|current|existing|expanded|activity|workflow|blue sky|process) )*(?:diagram|workflow|flowchart)';
    const paths = '(?:(?:the|all|these|my|our|results of|outcomes of|saved|retained|approved|agreed|selected|new|alternative|exception|other|scenario|triage) )*(?:scenarios|paths|branches|exceptions|answers|decisions|alternative flows|scenario triage)';
    const scope = paths + '(?: and ' + paths + ')?';
    return new RegExp('^(?:update|expand|redraw|regenerate|generate|create|draw|verify|build|revise|refresh) ' + diagram +
      '(?: and business rules| (?:with|using|based on|from|to (?:include|reflect|show|incorporate|add)) ' + scope + ')?$').test(words) ||
      new RegExp('^(?:add|include|show|incorporate|apply|embed) ' + scope + ' (?:on|in|into|to) ' + diagram + '$').test(words);
  }

  function discoveryGuide(state, starting = false) {
    const focus = id => () => byId(id)?.focus();
    const guide = (stage, reply, label, run) => ({ stage, reply, label, run });
    if (!state.diagram) return guide('discovery', 'First, let’s establish the successful path. What should the person who starts this process receive at the end?');
    const issue = workflowIssue(state.diagram);
    if (issue) return guide('repair', 'Before Scenario Triage, we need to correct the workflow. ' + issue + ' Tell me how that path should end.');
    if (state.diagram.openDecisions.length) return guide('questions',
      'Before Scenario Triage, resolve the open workflow decisions and select Update workflow. ' + state.diagram.openDecisions[0],
      'Review open decisions', focus('workflow-answer-1'));
    if (!workflowReady(state)) {
      if (pendingTriageStart(state, starting)) return guide('confirm',
        'Revision ' + state.revision + ' is still marked Draft. Check the diagram. If it’s correct, select Confirm workflow and start Scenario Triage. I’ll draft the scenarios immediately.',
        'Confirm workflow and start Scenario Triage', () => confirmRevision(state, true));
      return guide('confirm',
        'Revision ' + state.revision + ' is a draft. Select Confirm workflow after checking the diagram. A chat reply cannot approve this revision.',
        'Review draft', focus('confirm-workflow'));
    }
    if (!canStartTriage(state)) return guide('assignment',
      'The next stage is Scenario Triage. Your Blue-Sky workflow is confirmed. First, link this use case to the capability that owns it. Select Assign to a capability, then return to this use case to start Scenario Triage.',
      'Assign to a capability', () => startCapabilityAssignment(state));
    if (!state.triage) return guide('triage',
      triageOffer,
      'Start Scenario Triage', () => openTriage(state));
    if (state.triage.workflowRevision !== state.revision) return guide('refresh',
      'Scenario Triage was based on an earlier workflow. Refresh the scenario backlog against the newly confirmed revision and check the previous decisions.',
      'Refresh scenarios', () => openExpansion(state));
    const pending = firstUnansweredScenario(state.triage);
    if (pending) return guide('decision', 'Scenario Triage is under way. Review ' + pending.id + ' · ' + pending.title + ' and save the decision. ' + pending.question,
      'Review Scenario Triage', () => openTriage(state));
    if (!state.triage.scenarios.some(item => item.disposition === 'retained')) return guide('review',
      'No scenarios are retained. Review Scenario Triage before expanding the workflow. Keep at least the successful path.',
      'Review Scenario Triage', () => openTriage(state));
    const expansion = currentExpansion(state);
    if (expansion?.workflow?.openDecisions?.length || expansion?.decisionsPending) return guide('decisions',
      'Resolve the outstanding decisions below the expanded workflow and review the updated paths.',
      'Review decisions', showExpansion);
    if (!expansion?.verified || !state.triage.confirmed || expansion.pendingRelatedModels?.length) {
      const label = enabled(state,'rules') ? 'Verify the expanded workflow and business rules' : 'Verify the expanded workflow';
      return guide('verify', 'Review the proposed scenarios and their outcomes in Scenario Triage. When you agree with them, select “' + label + '”.', label, () => openExpansion(state));
    }
    return guide('verified', 'Scenario Triage and workflow verification are complete. Review the acceptance criteria and impact assessment under Tasks before handover.');
  }

  // Keep the intent tied to a single revision. Only a labelled button can
  // confirm that revision. A chat acknowledgement never approves a draft.
  function pendingTriageStart(state, starting = false) {
    if (!state.diagram || state.triage || !assignedCapability(state) || state.diagram.openDecisions.length ||
        workflowIssue(state.diagram) || state.revision === state.confirmedRevision) return false;
    return starting || offeredTriage(state) || state.turns?.at(-1)?.startTriageRevision === state.revision;
  }

  function confirmRevision(state, start = false) {
    if (requesting || problemState() !== state || !state.diagram || workflowIssue(state.diagram)) return;
    if (start && !pendingTriageStart(state)) return;
    const next = { ...state, confirmedRevision: state.revision };
    if (!next.triage) next.turns = [...(state.turns ?? []),
      { speaker:'Athena', message:start ? 'Workflow revision ' + state.revision + ' confirmed.' : discoveryGuide(next).reply }];
    if (!saveProblem(next)) return;
    banner.textContent = '';
    render();
    if (start) return openTriage(next);
    if (!next.triage) revealConversation();
    if (next.triage && !next.diagram.openDecisions.length && assignedCapability(next)) return openExpansion(next);
  }

  function showDiscoveryAction(state) {
    const host = byId('discovery-action');
    host.replaceChildren();
    if (!state.diagram || requesting) return;
    const next = discoveryGuide(state);
    if (!next.run) return;
    // A stored draft may have an older chat response, or no chat at all.
    byId('diagnostic-history').hidden = false;
    const action = element('button', next.label, 'primary');
    action.type = 'button';
    action.addEventListener('click', () => {
      if (requesting || problemState() !== state || !window.athenaWorkflow.problemSelected()) return;
      toggleTasks(false);
      return discoveryGuide(state).run?.();
    });
    host.append(action);
  }

  function renderTasks(state) {
    const questionCount = state.diagram?.openDecisions.length ?? 0;
    const confirmed = !!state.diagram && !workflowIssue(state.diagram) && state.confirmedRevision === state.revision;
    const guide = message => () => { banner.textContent = message; };
    const focusWorkflow = () => {
      const target = byId('confirm-workflow') ?? byId('workflow-title');
      target.scrollIntoView({ block: 'center' });
      target.focus();
    };
    const ask = message => () => {
      banner.textContent = message;
      promptField.focus();
    };
    const tasks = [
      ['Describe the problem situation', !!state.brief, ask(state.brief ? '' : question)],
      ['Draft the Blue-Sky workflow', !!state.diagram, state.diagram ? focusWorkflow
        : ask('Describe the workflow in Ask Athena to draft it.')],
      ['Resolve open workflow questions', !!state.diagram && !questionCount,
        questionCount ? () => byId('workflow-answer-1')?.focus()
          : guide(state.diagram ? 'All workflow questions are resolved.' : 'Draft the Blue-Sky workflow first.')],
      ['Confirm the Blue-Sky workflow', confirmed, state.diagram ? focusWorkflow : guide('Draft the Blue-Sky workflow first.')],
      ['Assign to a capability', !!assignedCapability(state),
        assignedCapability(state) || workflowReady(state) ? () => startCapabilityAssignment(state)
          : guide('Resolve open questions and confirm the Blue-Sky workflow first.')],
      ['Scenario Triage', triageComplete(state), state.triage || canStartTriage(state)
        ? () => openTriage(state)
        : guide(workflowReady(state) ? 'Assign this problem situation to a capability first.'
          : 'Resolve open questions and confirm the Blue-Sky workflow first.')],
      [enabled(state,'rules')?'Verify the expanded workflow and business rules':'Verify the expanded workflow', !!currentExpansion(state)?.verified && !currentExpansion(state)?.pendingRelatedModels?.length,
        () => openExpansion(state)]
    ];
    if(state.enabledModels) tasks.push(['Create User Stories',!!storiesOf(state).length,()=>goModel('stories')]);
    const next = tasks.findIndex(([, done]) => !done);
    const list = byId('workflow-task-list');
    list.replaceChildren(...tasks.map(([label, done, handler], index) => {
      const item = element('li');
      item.dataset.status = done ? 'done' : index === next ? 'next' : 'pending';
      const mark = element('span', done ? '✓' : '●', 'workflow-task-mark');
      mark.setAttribute('aria-hidden', 'true');
      const status = element('span', index === next ? 'Next' : '', 'workflow-task-next');
      item.setAttribute('aria-label', label + ', ' + (done ? 'completed' : index === next ? 'next task' : 'pending'));
      item.append(mark, taskAction(label, handler), status);
      if (index === 6 && expandingWorkflow) {
        item.append(element('span', 'Athena is drafting the expanded workflow…', 'triage-progress workflow-task-progress'));
      }
      if (index === 6 && expansionStatus && !expandingWorkflow) {
        item.append(element('span', expansionStatus, syncingWorkflowModels
          ? 'triage-progress workflow-task-progress' : 'workflow-task-progress'));
      }
      if (label === 'Scenario Triage' && requesting && triageOpen && (!state.triage || state.triage.workflowRevision !== state.revision)) {
        item.append(element('span', 'Athena is drafting scenarios…', 'triage-progress workflow-task-progress'));
      }
      if (index === 2 && questionCount) {
        for (const question of state.diagram.openDecisions) {
          item.append(element('p', question, 'workflow-task-question'));
        }
      }
      return item;
    }));
  }

  function renderMandatoryTasks(state) {
    const expansion = currentExpansion(state);
    const ready=!!storiesOf(state).length || (enabled(state,'workflow') && !!expansion?.verified);
    const approved=approvedCriteria(state);
    const impactApproved = impactAssessmentApproved(state);
    const tasks = [
      ['Review and approve acceptance criteria', () => {
        if(storiesOf(state).length || !enabled(state,'workflow') || state.enabledModels) return goModel('criteria');
        if (!currentExpansion(state)?.criteria.length) {
          banner.textContent = 'Build the expanded workflow to draft acceptance criteria.';
          return;
        }
        relatedView = 'workflow';
        render();
        const criteria = byId('workflow-acceptance-criteria');
        if (criteria) {
          criteria.open = true;
          criteria.querySelector('summary')?.focus();
          criteria.scrollIntoView({ block: 'center' });
        }
        banner.textContent = '';
      }],
      ['Approve impact assessment', () => {
        relatedView = 'impact';
        render();
        byId('impact-title')?.focus();
      }]
    ];
    const rows = tasks.map(([label, action], index) => {
      const row = element('li');
      const done = (index === 0 && approved) || (index === 1 && impactApproved);
      const next = ready && index === (!approved ? 0 : !impactApproved ? 1 : -1);
      row.dataset.status = done ? 'done' : next ? 'next' : 'pending';
      const mark = element('span', done ? '✓' : '●', 'workflow-task-mark');
      mark.setAttribute('aria-hidden', 'true');
      row.append(mark, taskAction(label, action), element('span', next ? 'Next' : '', 'workflow-task-next'));
      return row;
    });
    const exportRow = element('li', '', 'impact-export-task');
    exportRow.append(taskAction('Export impact assessment', () => openHandoverDialog(problemState())));
    byId('mandatory-task-list').replaceChildren(...rows, exportRow);
  }

  function taskAction(label, handler) {
    const button = element('button', label, 'workflow-task-label');
    button.type = 'button';
    button.disabled = requesting;
    button.addEventListener('click', handler);
    return button;
  }

  function workflowReady(state) {
    return !!state.diagram && state.confirmedRevision === state.revision && !state.diagram.openDecisions.length && !workflowIssue(state.diagram);
  }

  function canStartTriage(state) {
    return workflowReady(state) && !!assignedCapability(state);
  }

  function assignedCapability(state) {
    return window.athenaProjects?.rootCanvasCapabilities().find(item => item.id === state.capabilityAssignment?.id &&
      state.capabilityAssignment?.id);
  }

  function enterCapability(capability) {
    activeArea = 'capability';
    banner.textContent = '';
    renderDiagnostic();
    window.athenaCanvas?.focusCapability(capability.id);
  }

  async function startCapabilityAssignment(state) {
    if (requesting || problemState() !== state) return;
    const existing = assignedCapability(state);
    if (existing) { enterCapability(existing); return; }
    if (!workflowReady(state)) return;
    if (!accessField.value) {
      banner.textContent = 'Open Project and enter your AI access code to suggest a capability.';
      return;
    }
    requesting = true;
    byId('diagnostic-send').disabled = true;
    banner.textContent = 'Athena is suggesting a capability…';
    render();
    let created;
    try {
      const response = await fetch('/api/diagnostic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
        body: JSON.stringify({ phase: 'capability-assignment', message: 'Suggest a capability name.',
          context: { diagram: state.diagram, evaluation: state.evaluation, brief: state.brief,
            revision: state.revision, confirmedRevision: state.confirmedRevision } })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Athena could not suggest a capability.');
      const name = typeof result.name === 'string' ? result.name.trim() : '';
      if (!/\S+\s+\S/.test(name) || name.length > 90) throw new Error('Athena returned an invalid capability name. Try again.');
      const capability = { id: crypto.randomUUID(), name, description: '' };
      const selected = selectedProblem();
      const items = problemItems().map(item => item.id === selected.id
        ? { ...item, state: { ...state, capabilityAssignment: { id: capability.id, confirmed: true } } } : item);
      const { problemSituation, ...rest } = diagnosticState;
      const next = { ...rest, problemSituations: items, activeProblemId: selected.id };
      window.athenaProjects.saveCapabilityAssignment(next, capability);
      diagnosticState = next;
      created = capability;
    } catch (error) {
      banner.textContent = error.message;
    } finally {
      requesting = false;
      byId('diagnostic-send').disabled = false;
      if (created) enterCapability(created);
      else render();
    }
  }

  function openCapabilityUseCases(capabilityId) {
    if (requesting || !editor.hidden) return;
    if (!saveDiagnostic({
      ...diagnosticState,
      root: rootForm.hidden ? diagnosticState.root : currentRoot(),
      draft: currentDraft()
    })) return;
    activeArea = 'problem';
    showUseCaseDiagram = true;
    useCaseCapabilityId = capabilityId;
    banner.textContent = '';
    renderDiagnostic();
    byId('use-case-diagram-title').focus();
  }

  function rolesFor(item,automatic=false) {
    const state=item.state;
    const roles=!automatic && item.uml?.roles || [
      ...(state.reporting?.actors || '').split(/[\n,;]+/),
      ...allStories(item).filter(s=>s.include!==false).map(s=>s.actor)
    ];
    // Normalise diagram labels only. Preserve the original wording in saved stories.
    const unique=new Map();
    for(const role of roles.filter(Boolean)) {
      const name=role.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').trim().replace(/\s+/g,' ')
        .replace(/^(restaurant|restuarant|resturant|restrant|restaraunt) manager$/i,'Restaurant Manager');
      if(name) unique.set(name.toLowerCase(),name);
    }
    return [...unique.values()];
  }

  function editAssociations(item) {
    const dialog=element('dialog','','uc-editor');
    document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    dialog.setAttribute('aria-label','Edit actors and relationships');
    const form=element('form');
    dialog.append(form);
    const label=element('label','Actors · one role per line');
    const input=element('textarea');
    input.rows=4;
    input.placeholder='Restaurant Manager';
    label.append(input);
    const auto=element('input');
    auto.type='checkbox';
    auto.checked=!item.uml?.roles;
    const automatic=element('label');
    automatic.append(auto,' Use actors from reporting and included User Stories');
    input.value=rolesFor(item).join('\n');
    input.readOnly=auto.checked;
    auto.onchange=()=>{
      input.readOnly=auto.checked;
      if(auto.checked) input.value=rolesFor(item,true).join('\n');
      else input.focus();
    };
    form.append(element('h2',useCaseName(item)),automatic,label,element('h3','Relationships from this use case'),
      element('p','Include when this use case always uses another. Extend when this use case adds optional behaviour to another. Cross-capability links appear in the full diagram.'));
    const fields=[];
    for(const target of problemItems().filter(t=>t.id!==item.id)) {
      const row=element('label',useCaseName(target),'uc-relation');
      const select=element('select');
      for(const [value,text] of [['','None'],['include','«include»'],['extend','«extend»']]) select.add(new Option(text,value));
      select.value=item.uml?.links?.find(l=>l.id===target.id)?.kind || '';
      fields.push({id:target.id,select});
      row.append(select);
      form.append(row);
    }
    if(!fields.length) form.append(element('p','Add a second use case to define a relationship.'));
    const controls=element('div','','actions');
    const cancel=element('button','Cancel');
    cancel.type='button';
    cancel.onclick=()=>dialog.close();
    controls.append(element('button','Save relationships','primary'),cancel);
    const error=element('p');
    error.setAttribute('role','alert');
    form.append(error,controls);
    form.onsubmit=e=>{
      e.preventDefault();
      const links=fields.filter(f=>f.select.value).map(f=>({id:f.id,kind:f.select.value}));
      const roles=auto.checked?null:input.value.split(/[\n,;]+/).map(r=>r.trim()).filter(Boolean);
      const items=problemItems().map(t=>t.id===item.id?{...t,uml:{roles,links}}:t);
      if(!saveItems(items,selectedProblem().id)){error.textContent='Unable to save relationships.';return;}
      dialog.close();
      render();
    };
    dialog.showModal();
  }

  function drawUseCases(diagram,items,capability) {
    const actors=new Map(),nodes=new Map(),links=[];
    const board=element('div','','uc-board');
    const people=element('div','','uc-actors');
    const boundary=element('div','','uc-boundary');
    const cases=element('div','','uc-cases');
    const lines=svgElement('svg',{'aria-hidden':'true'});
    board.append(people,boundary,lines);
    boundary.append(element('strong',capability?.name || activeProject().name),cases);
    diagram.append(board);
    for(const item of items) {
      const roles=rolesFor(item);
      const row=element('div','','uc-entry');
      const open=element('button',useCaseName(item),'use-case-node');
      open.onclick=()=>selectProblem(item.id);
      const edit=element('button',roles.length?'Edit relationships':'Add actor','uc-edit');
      edit.setAttribute('aria-label',edit.textContent+' for '+useCaseName(item));
      edit.onclick=()=>editAssociations(item);
      const meta=element('div','','uc-meta');
      meta.append(edit);
      row.append(open,meta);
      cases.append(row);
      nodes.set(item.id,open);
      const descriptions=[];
      for(const link of item.uml?.links || []) {
        const target=problemItems().find(t=>t.id===link.id);
        if(!target || !['include','extend'].includes(link.kind)) continue;
        descriptions.push('«'+link.kind+'» '+useCaseName(target));
        if(items.some(t=>t.id===target.id)) links.push({...link,from:item.id});
        else row.append(element('small','«'+link.kind+'» '+useCaseName(target)+' (outside scope)'));
      }
      open.setAttribute('aria-description',['Actors '+(roles.join(', ') || 'unassigned'),...descriptions].join('. '));
      for(const role of roles) {
        const key=role.toLowerCase();
        if(!actors.has(key)) {
          const person=element('div','','uc-person');
          const icon=svgElement('svg',{width:54,height:70,viewBox:'0 0 54 70',fill:'none',stroke:'#284563','stroke-width':3,'stroke-linecap':'round'});
          icon.append(svgElement('circle',{cx:27,cy:11,r:9}),svgElement('path',{d:'M27 20V44 M8 29H46 M11 66L27 44L43 66'}));
          person.append(icon,element('strong',role));
          people.append(person);
          actors.set(key,{icon,targets:new Set()});
        }
        actors.get(key).targets.add(open);
      }
    }
    if(!actors.size) people.append(element('p','Choose Add actor to connect a role to a use case.'));
    const ports=new Map();
    for(const [id,node] of nodes) {
      const edges=links.filter(l=>l.from===id || l.id===id);
      ports.set(id,edges);
      node.style.minHeight=Math.max(76,edges.length*36+18)+'px';
    }
    const space=links.length?115+links.length*22:24;
    board.style.minWidth=(620+space)+'px';
    cases.style.paddingRight=space+'px';
    function connect() {
      const origin=board.getBoundingClientRect();
      const point=(el,right)=>{
        const r=el.getBoundingClientRect();
        return [(right?r.right:r.left)-origin.left,r.top+r.height/2-origin.top];
      };
      lines.replaceChildren();
      for(const {icon,targets} of actors.values()) {
        const [x1,y1]=point(icon,true);
        for(const target of targets) {
          const [x2,y2]=point(target,false);
          lines.append(svgElement('line',{x1,y1,x2,y2,stroke:'#506988','stroke-width':1.6}));
        }
      }
      function port(id,edge) {
        const edges=ports.get(id),node=nodes.get(id);
        const offset=(edges.indexOf(edge)-(edges.length-1)/2)*24;
        const [x,y]=point(node,true);
        const inset=node.offsetWidth/2*(1-Math.sqrt(1-(2*offset/node.offsetHeight)**2));
        return [x-inset,y+offset,x];
      }
      links.forEach((edge,i)=>{
        const {from,id,kind}=edge;
        const [a,b,right]=port(from,edge),[x,y]=port(id,edge);
        const lane=right+98+i*22;
        const path=svgElement('path',{d:'M'+a+' '+b+' H'+lane+' V'+y+' H'+x,stroke:'#5c418c','stroke-dasharray':'6 4',fill:'none','stroke-width':1.6});
        const head=svgElement('path',{d:'M'+(x+10)+' '+(y-5)+' L'+x+' '+y+' l10 5',stroke:'#5c418c',fill:'none','stroke-width':2});
        const text=svgElement('text',{x:right+9,y:b-6,fill:'#532b86','font-size':14});
        text.textContent='«'+kind+'»';
        lines.append(path,head,text);
      });
    }
    resize=new ResizeObserver(connect);
    resize.observe(board);
    resize.observe(cases);
    resize.observe(people);
  }

  function renderUseCaseDiagram() {
    const capability = diagramParent();
    const items = visibleCases();
    const heading = element('h2', 'Use Case Diagram');
    heading.id = 'use-case-diagram-title';
    heading.tabIndex = -1;
    pendingArea.append(heading);
    const diagram = element('div', '', 'use-case-diagram');
    if (items.length) {
      drawUseCases(diagram,items,capability);
    } else {
      diagram.append(element('p', capability ? 'No use cases are linked to this capability yet.' : 'No use cases yet.'));
    }
    pendingArea.append(diagram);
    if (!capability) return;
    const unlinked = problemItems().filter(item => !item.state.capabilityAssignment);
    if (!unlinked.length) return;
    const controls = element('div', '', 'actions');
    const choices = element('select');
    choices.setAttribute('aria-label', 'Unlinked use cases');
    choices.add(new Option('Choose an unlinked use case', ''));
    for (const item of unlinked) choices.add(new Option(useCaseName(item), item.id));
    const attach = element('button', 'Link existing use case', 'primary');
    attach.type = 'button';
    attach.disabled = true;
    choices.onchange = () => { attach.disabled = !choices.value; };
    attach.onclick = () => {
      if (requesting || diagramParent()?.id !== capability.id) return;
      const current = problemItems();
      const target = current.find(item => item.id === choices.value);
      if (!target || target.state.capabilityAssignment) return;
      const linked = current.map(item => item !== target ? item : {
        ...item, state: { ...item.state, capabilityAssignment: { id: capability.id, confirmed: true } }
      });
      if (saveItems(linked, target.id)) render();
    };
    controls.append(choices, attach);
    pendingArea.insertBefore(controls, diagram);
  }

  const optionalModels={workflow:'Workflow',mockup:'Mockup',information:'Information',component:'Component',messaging:'Messaging',rules:'Business Rules',nfr:'Non-functional Requirements'};
  const requiredModels={stories:'User Stories',criteria:'Acceptance Criteria'};
  const defaults=Object.keys(optionalModels).filter(k=>k!=='nfr');
  function enabled(state,key) {
    return !(key in optionalModels) || (state.enabledModels ?? defaults).includes(key);
  }
  function pickerFor(models) {
    const group=element('fieldset','','model-choice');
    group.append(element('legend','Models for this use case'));
    for(const [k,title] of Object.entries({...requiredModels,...optionalModels})) {
      const label=element('label');
      const box=element('input');
      box.type='checkbox';box.value=k;box.disabled=k in requiredModels;
      box.checked=box.disabled || models.includes(k);
      label.append(box,' '+title+(box.disabled?' (required)':''));
      group.append(label);
    }
    for(const label of ['Select all','Clear optional models']) {
      const b=element('button',label);
      b.type='button';
      b.onclick=()=>group.querySelectorAll('input:enabled').forEach(box=>box.checked=label==='Select all');
      group.append(b);
    }
    group.append(element('p','Impact Assessment is always available. Switching off a model preserves its saved work.'));
    return group;
  }
  const readModels=group=>[...group.querySelectorAll('input:enabled:checked')].map(b=>b.value);
  const newModels=pickerFor(defaults);
  byId('new-problem-error').before(newModels);
  const setType=()=>{newModels.hidden=byId('case-type').value!=='Functional';};
  byId('case-type').addEventListener('change',setType);
  function configure() {
    const state=problemState();
    const dialog=element('dialog','','uc-editor');
    dialog.setAttribute('aria-label','Configure models');
    document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    const group=pickerFor(state.enabledModels ?? defaults);
    const save=element('button','Save models','primary');
    const cancel=element('button','Cancel');
    cancel.onclick=()=>dialog.close();
    save.onclick=()=>{
      const enabledModels=readModels(group);
      if(JSON.stringify(enabledModels)===JSON.stringify(state.enabledModels ?? defaults)) return dialog.close();
      if(!saveProblem({...state,enabledModels,impactAssessment:{items:{},...state.impactAssessment,approved:false}})) return;
      dialog.close();
      if(!enabled(problemState(),relatedView)) relatedView='stories';
      render();
    };
    dialog.append(element('h2','Configure models'),element('p',useCaseName(selectedProblem())),group,save,cancel);
    dialog.showModal();
  }
  function storiesOf(state) {
    return (state.manualStories || []).filter(s=>s.include!==false);
  }
  function storyText(s) {
    return 'As the '+s.actor.replace(/^the\s+/i,'')+', I want '+s.need.replace(/[.,]$/,'')+', so that I '+s.benefit.replace(/^(so that )?I\s+/i,'');
  }
  function decisions(state) {
    return (state.storyQuestions || []).filter(q=>q.answer || q.deferred);
  }
  function reviewKey(q) {
    return q.storyId+'|'+q.question.trim().toLowerCase().replace(/[?.!]+$/,'');
  }
  function versionData(item,state) {
    const scoped=exportScope(state);
    const capability=assignedCapability(state);
    return {useCase:{id:item.id,name:useCaseName(item),subtitle:item.name},
      capability:capability?{id:capability.id,name:capability.name,description:capability.description}:null,
      state:scoped,expansion:enabled(state,'workflow') && currentExpansion(state)?scoped.expansion:null,
      assessment:impactItems(state).map(model=>({title:model.title,available:!!model.model,status:currentImpactDecision(state,model) ?? 'pending'})),
      impactApproved:impactAssessmentApproved(state),acceptanceApproved:approvedCriteria(state)};
  }
  function versions(item) {return item.requirementVersions || [];}
  function sameVersion(last,data) {
    return last && JSON.stringify(last.data)===JSON.stringify(data);
  }
  function saveVersion(note) {
    const item=selectedProblem();
    const data=versionData(item,item.state);
    const history=versions(item);
    if(sameVersion(history.at(-1),data)) return history.at(-1);
    const entry={number:history.length+1,at:new Date().toISOString(),note,data:structuredClone(data)};
    if(!saveItems(problemItems().map(i=>i.id===item.id?{...i,requirementVersions:[...history,entry]}:i),item.id))
      throw Error('Could not save this version. Check project storage before exporting.');
    return entry;
  }
  function downloadVersion(entry) {
    const {data,...version}=entry;
    window.athenaHandover.download({...data,versionInfo:version},{
      workflow:(diagram,type)=>handoverWorkflowSvg(diagram,data.state.workflowLayouts?.[type]),
      information:model=>informationClassDiagram(model,'information'),
      component:model=>informationClassDiagram(model,'component'),
      messaging:model=>messagingSequenceDiagram(model),
      mockup:model=>mockupPreview(model)
    });
  }
  function versionHistory() {
    const item=selectedProblem();
    const current=versionData(item,item.state);
    const history=versions(item);
    const dialog=element('dialog','','uc-editor version-log');
    dialog.setAttribute('aria-label','Requirements history');
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    const close=element('button','Close');
    close.onclick=()=>dialog.close();
    const title=element('h2','Requirements history · '+useCaseName(item));
    const note=element('input');
    note.placeholder='Build or change note (optional)';
    note.setAttribute('aria-label',note.placeholder);
    note.maxLength=300;
    const save=element('button','Save version','primary');
    const message=element('p','Saved versions are read-only. Continue editing the current draft to prepare the next build.');
    save.disabled=!!sameVersion(history.at(-1),current);
    if(save.disabled) message.textContent='The current requirements match v'+history.length+'. Edit the use case to start a new draft.';
    save.onclick=()=>{
      try {saveVersion(note.value.trim());dialog.close();render();versionHistory();}
      catch(e){message.textContent=e.message;}
    };
    dialog.append(title,message,note,save,close);
    for(const entry of [...history].reverse()) {
      const d=element('details');
      const state=entry.data.state;
      d.append(element('summary','v'+entry.number+' · '+new Date(entry.at).toLocaleString('en-GB')+' · '+(entry.note || 'Saved requirements')));
      const before=storiesOf(state),now=storiesOf(item.state);
      for(const s of before) {
        const next=now.find(a=>a.id===s.id);
        d.append(element('strong',s.id),element('p',storyText(s)));
        if(!next || storyText(next)!==storyText(s)) d.append(element('p',next?'Current draft · '+storyText(next):'Removed from current draft','delta'));
      }
      for(const s of now.filter(a=>!before.some(b=>a.id===b.id))) d.append(element('p','Added since v'+entry.number+' · '+s.id+' · '+storyText(s),'delta'));
      for(const q of state.storyQuestions || []) d.append(element('p',q.storyId+' · '+q.question+' — '+(q.answer || (q.deferred?'Deferred':'Open'))));
      for(const c of state.storyCriteria?.items || []) d.append(element('p',c.id+' · Given '+c.given+' · When '+c.when+' · Then '+c.then));
      for(const [key,label] of [['rulesText','Rules'],['nfrText','Non-functional requirements']]) if(state[key]) d.append(element('p',label+' · '+state[key]));
      const zip=element('button','Download v'+entry.number+' ZIP');
      zip.onclick=()=>{try{downloadVersion(entry);}catch(e){message.textContent=e.message;}};
      d.append(zip);
      dialog.append(d);
    }
    dialog.showModal();
  }

  function reviewStories(panel,state) {
    const item=selectedProblem();
    const history=versions(item);
    const latest=history.at(-1);
    const label=!latest?'Draft · No saved version':sameVersion(latest,versionData(item,state))?'v'+latest.number:'Draft after v'+latest.number;
    const bar=element('div','','actionrow');
    const review=element('button','Ask Athena to review','primary');
    const log=element('button','Save version / history');
    log.onclick=versionHistory;
    bar.append(review,log,element('small',label));
    const feedback=element('p');
    feedback.setAttribute('role','status');
    panel.append(bar,feedback);
    const questions=state.storyQuestions || [];
    review.disabled=!storiesOf(state).length;
    review.onclick=async()=>{
      if(!accessField.value){feedback.textContent='Enter your AI access code in Project settings.';return;}
      review.disabled=true;
      feedback.textContent='Checking for missing decisions, ambiguities and conflicting requirements…';
      try {
        const res=await fetch('/api/diagnostic',{method:'POST',signal:AbortSignal.timeout(55000),
          headers:{'Content-Type':'application/json','X-Athena-Access-Code':accessField.value},
          body:JSON.stringify({phase:'story-review',message:'Review the current functional requirements.',
            context:{useCase:useCaseName(item),...storyContext(state),questions,criteria:liveCriteria(state)?.items,
              selectedModels:state.enabledModels ?? defaults,previousStories:latest?.data.state.manualStories}})});
        const result=await res.json();
        if(!panel.isConnected || state!==problemState() || log.disabled) return;
        if(!res.ok || !Array.isArray(result.questions)) throw Error(result.error || 'Review failed. Please try again.');
        const keys=new Set(questions.map(reviewKey));
        const added=[];
        for(const q of result.questions.slice(0,6)) {
          if(!storiesOf(state).some(s=>s.id===q.storyId) || typeof q.question!=='string' || !q.question.trim() || keys.has(reviewKey(q))) continue;
          keys.add(reviewKey(q));
          added.push({storyId:q.storyId,question:q.question.trim(),answer:'',deferred:false});
        }
        if(!added.length){feedback.textContent='Athena found no new questions.';return;}
        if(!saveProblem({...state,storyQuestions:[...questions,...added]})) throw Error('Could not save review questions.');
        render();
      } catch(e) {feedback.textContent=e.message;}
      finally {review.disabled=log.disabled;}
    };
    if(!questions.length) return;
    const open=questions.filter(q=>!q.answer && !q.deferred).length;
    const group=element('details','','review-questions');
    group.open=!!open;
    group.append(element('summary','Review questions · '+open+' open · '+questions.filter(q=>q.deferred).length+' deferred'));
    const fields=questions.map(q=>{
      const card=element('div','','tile');
      const story=storiesOf(state).find(s=>s.id===q.storyId);
      if(story) card.append(element('small',q.storyId+' · '+story.need));
      const label=element('label',q.question);
      const box=element('textarea');
      box.rows=2;box.value=q.answer;box.placeholder='Record the decision';
      label.append(box);
      const defer=element('input');
      defer.type='checkbox';defer.checked=q.deferred;
      const option=element('label');
      option.append(defer,' Defer this question');
      box.disabled=defer.checked;
      defer.disabled=!!box.value.trim();
      box.oninput=()=>{defer.disabled=!!box.value.trim();};
      defer.onchange=()=>{box.disabled=defer.checked;};
      card.append(label,option);group.append(card);
      return {box,defer,q};
    });
    const save=element('button','Save answers','primary');
    save.onclick=()=>{
      const storyQuestions=fields.map(({box,defer,q})=>({...q,answer:box.value.trim(),deferred:defer.checked}));
      if(JSON.stringify(storyQuestions)===JSON.stringify(questions)){render();return;}
      if(!saveProblem({...state,storyQuestions,impactAssessment:{items:{},...state.impactAssessment,approved:false}})) return;
      render();banner.textContent='Review answers saved.';
    };
    group.oninput=()=>{review.disabled=log.disabled=true;feedback.textContent='Save answers before leaving this screen.';};
    group.append(save);panel.append(group);
  }
  function storyContext(state) {
    const review=decisions(state);
    return {stories:storiesOf(state).map(s=>({id:s.id,actor:s.actor,need:s.need,benefit:s.benefit,include:true})),
      reviewDecisions:review.length?review:undefined,
      businessRules:enabled(state,'rules')?state.rulesText:undefined,
      nonFunctionalRequirements:enabled(state,'nfr')?state.nfrText:undefined};
  }
  function storySource(state) {return JSON.stringify(storyContext(state));}
  function liveCriteria(state) {
    const c=state.storyCriteria;
    return c && c.source===storySource(state)?c:null;
  }
  function approvedCriteria(state) {
    return storiesOf(state).length ? !!liveCriteria(state)?.approved :
      !state.enabledModels && acceptanceCriteriaApproved(state,currentExpansion(state));
  }
  function goModel(key) {relatedView=key;modelStatus='';render();}
  function renderStoryArea(state) {
    const stories=storiesOf(state);
    pendingArea.append(element('h2',useCaseName(selectedProblem())),relatedModelLinks());
    const panel=element('div','','rm functional-panel');
    pendingArea.append(panel);
    panel.append(element('h3',requiredModels[relatedView] || optionalModels[relatedView]));
    if(relatedView==='stories') {
      reviewStories(panel,state);
      if(!stories.length) panel.append(element('p','Add your first User Story to describe who needs what and why.'));
      for(const s of stories) {
        const card=element('article','','tile');
        card.append(element('strong',s.id),element('p',storyText(s)),taskAction('Edit story',()=>editManualStory(s)));
        if(s.manual) card.append(deleteStoryButton(s));
        panel.append(card);
      }
      panel.append(taskAction('Add User Story',()=>editManualStory()));
    } else if(relatedView==='criteria') {
      if(!stories.length) {
        panel.append(taskAction('Add User Story',()=>editManualStory()));
        if(enabled(state,'workflow') && currentExpansion(state)) panel.append(acceptanceCriteriaReview(state,currentExpansion(state)));
        return;
      }
      const context=storyContext(state);
      const previous=state.storyCriteria;
      if(previous && !liveCriteria(state)) panel.append(element('p','Requirements changed. Review the earlier criteria or generate a new draft.'));
      const criteria=previous && {...previous,approved:liveCriteria(state)?.approved};
      window.reportModels.acceptance(panel,{stories:context.stories,input:{...context,functional:true,useCase:useCaseName(selectedProblem()),questions:[]}},
        {criteria,review:{}},({criteria})=>{
          if(state!==problemState() || !saveProblem({...state,storyCriteria:{...criteria,source:storySource(state)},impactAssessment:{items:{},...state.impactAssessment,approved:false}})) return false;
          render();return true;
        },()=>accessField.value);
    } else {
      const key=relatedView+'Text';
      const label=element('label','Enter one requirement per line');
      const box=element('textarea');
      box.rows=7;box.value=state[key] || '';
      box.placeholder=relatedView==='nfr'?'Describe measurable performance, reliability or compatibility requirements.':'Describe constraints or decisions that apply to these stories.';
      label.append(box);
      const save=element('button','Save requirements','primary');
      save.onclick=()=>{
        if(saveProblem({...state,[key]:box.value.trim(),impactAssessment:{items:{},...state.impactAssessment,approved:false}})) {
          render();banner.textContent='Requirements saved.';
        }
      };
      panel.append(label,save);
      if(relatedView==='rules' && enabled(state,'workflow')) for(const rule of currentExpansion(state)?.rules || []) panel.append(element('p',rule.statement));
    }
  }
  function selectedTasks(state) {
    const list=byId('workflow-task-list');
    byId('workflow-tasks').hidden=false;
    const tasks=[['stories','Create User Stories',storiesOf(state).length],['criteria','Review acceptance criteria',approvedCriteria(state)],
      ...Object.entries(optionalModels).filter(([key])=>enabled(state,key)).map(([key,title])=>
        [key,title,key==='workflow'?currentExpansion(state)?.verified:state[key+'Text'] || state[key+'Model'] || (key==='mockup' && state.mockupDraft)])];
    list.replaceChildren(...tasks.map(([key,title,done])=>{
      const row=element('li');
      row.dataset.status=done?'done':key===relatedView?'next':'pending';
      row.append(element('span',done?'✓':'●','workflow-task-mark'),taskAction(title,()=>goModel(key)));
      return row;
    }));
  }

  function exportScope(state) {
    const out={...state};
    for(const key of Object.keys(out)) {
      if(!enabled(state,'workflow') && ['diagram','turns','expansion','workflowLayouts','triage','acceptanceReview','confirmedRevision','revision','evaluation','brief'].includes(key)) delete out[key];
      for(const model of ['mockup',...modelViews]) if(!enabled(state,model) && key.startsWith(model)) delete out[key];
    }
    if(!enabled(state,'rules')) {
      delete out.rulesText;
      if(out.expansion) out.expansion={...out.expansion,rules:[]};
    }
    if(!enabled(state,'nfr')) delete out.nfrText;
    if(out.expansion?.pendingRelatedModels) out.expansion={...out.expansion,pendingRelatedModels:out.expansion.pendingRelatedModels.filter(k=>enabled(state,k))};
    delete out.impactAssessment;
    if(out.storyCriteria && !liveCriteria(state)) delete out.storyCriteria;
    if(out.storyCriteria) {
      const {source,...criteria}=out.storyCriteria;
      out.storyCriteria={...criteria,approved:liveCriteria(state)?.approved || null,stale:!liveCriteria(state)};
    }
    return out;
  }
  function relatedModelLinks() {
    const nav = element('nav', '', 'related-model-links');
    nav.setAttribute('aria-label', 'Related use case models');
    for (const [view, label] of [
      ['workflow','Workflow'],...Object.entries(requiredModels),...Object.entries(optionalModels).slice(1),['impact','Impact Assessment']
    ]) {
      if(!enabled(problemState(),view)) continue;
      const link = element('button', label);
      link.type = 'button';
      link.disabled = requesting;
      if (relatedView === view) link.setAttribute('aria-current', 'page');
      link.addEventListener('click', () => {
        if (requesting || relatedView === view) return;
        relatedView = view;
        modelStatus = '';
        render();
        byId({ workflow: 'workflow-title', mockup: 'mockups-title', information: 'information-title', component: 'component-title', messaging: 'messaging-title', impact: 'impact-title' }[view])?.focus();
      });
      nav.append(link);
    }
    const config=element('button','Configure models');
    config.disabled=requesting;
    config.onclick=configure;
    nav.append(config);
    const history=element('button','Version history');
    history.disabled=requesting;
    history.onclick=versionHistory;
    nav.append(history);
    return nav;
  }

  function impactItems(state) {
    const expansion = enabled(state,'workflow')?currentExpansion(state):null;
    const workflow = expansion?.workflow ?? state.diagram;
    return [
      ['workflow', 'Workflow', workflow, expansion?.verified ? 'Verified expanded workflow' : 'Workflow draft'],
      ['mockup', 'Mockup', state.mockupDraft, 'Screen states'],
      ['information', 'Information', state.informationModel, 'Entities and relationships'],
      ['component', 'Component', state.componentModel, 'Responsibilities and dependencies'],
      ['messaging', 'Messaging', state.messagingModel, 'Participants and message flows'],
      ['rules','Business Rules',[state.rulesText,...(expansion?.rules || []).map(r=>r.statement)].filter(Boolean).join('\n'),'Business rules'],
      ['nfr','Non-functional Requirements',state.nfrText,'Quality and performance requirements']
    ].filter(([key])=>enabled(state,key) && (key!=='rules' || state.enabledModels || state.rulesText)).map(([key, title, model, description]) => ({
      key, title, model, description,
      source: model ? JSON.stringify(key === 'workflow' ? [workflowModelSource(model), description] : model) : ''
    }));
  }

  function currentImpactDecision(state, item) {
    const decision = state.impactAssessment?.items?.[item.key];
    return decision?.source === item.source ? decision.status : null;
  }

  function impactAssessmentApproved(state) {
    return approvedCriteria(state) && !!state.impactAssessment?.approved && impactItems(state).every(item => currentImpactDecision(state, item));
  }

  function renderImpactAssessment(state) {
    const heading = element('h2', 'Impact Assessment');
    heading.id = 'impact-title';
    heading.tabIndex = -1;
    const message = element('p');
    message.setAttribute('role', 'status');
    const items = impactItems(state);
    const list = element('div', '', 'impact-checklist');
    pendingArea.append(heading, element('p', useCaseName(selectedProblem())), relatedModelLinks(),
      element('p', 'Review the saved models for this use case. Approve each one you need, or mark it Not applicable.'),
      list);
    for(const [key,label,lines] of [
      ['stories','User Stories',storiesOf(state).map(s=>s.id+' · '+storyText(s))],
      ['criteria','Acceptance Criteria',liveCriteria(state)?.items.map(c=>c.id+' · '+c.title+' · '+c.then) || []]
    ]) {
      if(!state.enabledModels && !storiesOf(state).length) continue;
      const row=element('section','','impact-checklist-item');
      const preview=element('div',lines.join(' '),'impact-thumbnail story-sample');
      const body=element('div');
      body.append(taskAction(label,()=>goModel(key)),element('p',key==='criteria'?(approvedCriteria(state)?'Approved':'Review required'):lines.length+' included'));
      row.append(preview,body);list.append(row);
    }
    const approve = element('button', 'Approve impact assessment', 'primary');
    approve.type = 'button';
    function updateStatus() {
      const latest = problemState();
      const complete = items.every(item => currentImpactDecision(latest, item));
      const approved = impactAssessmentApproved(latest);
      approve.disabled = requesting || !complete || approved || !approvedCriteria(latest);
      message.textContent = !approvedCriteria(latest)?'Review and approve acceptance criteria first.':approved ? 'Impact assessment approved.'
        : complete ? 'Checklist complete. Ready to approve.' : 'Review the selected models to approve the assessment.';
    }
    for (const item of items) {
      const row = element('section', '', 'impact-checklist-item');
      const preview = element('div', '', 'impact-thumbnail');
      preview.append(typeof item.model==='string'?element('small',item.model.slice(0,130)):item.model ? impactThumbnail(item) : element('span', 'No saved model'));
      const content = element('div');
      const open = taskAction(item.title, () => {
        relatedView = item.key;
        modelStatus = '';
        render();
      });
      const title = element('h3');
      title.append(open);
      content.append(title);
      content.append(element('p', item.model ? item.description : 'Build this model or mark it Not applicable.'));
      const choices = element('fieldset', '', 'impact-choices');
      const legend = element('legend', 'Review ' + item.title);
      legend.className = 'impact-sr-only';
      choices.append(legend);
      const radios = [];
      for (const [status, label] of [['approved', 'Approved'], ['not-applicable', 'Not applicable']]) {
        const wrapper = element('label');
        const choice = element('input');
        choice.type = 'radio';
        choice.name = 'impact-' + item.key;
        choice.value = status;
        choice.checked = currentImpactDecision(state, item) === status;
        choice.disabled = requesting || (status === 'approved' && !item.model);
        radios.push(choice);
        choice.addEventListener('change', () => {
          if (!choice.checked || requesting) return;
          const latest = problemState();
          const next = { ...latest.impactAssessment?.items, [item.key]: { source: item.source, status } };
          if (!saveProblem({ ...latest, impactAssessment: { items: next, approved: false } })) {
            const saved = currentImpactDecision(latest, item);
            for (const radio of radios) radio.checked = radio.value === saved;
            message.textContent = 'Athena could not save this checklist decision.';
            return;
          }
          renderMandatoryTasks(problemState());
          updateStatus();
        });
        wrapper.append(choice, element('span', label));
        choices.append(wrapper);
      }
      content.append(choices);
      row.append(preview, content);
      list.append(row);
    }
    approve.addEventListener('click', () => {
      const latest = problemState();
      if (requesting || !approvedCriteria(latest) || !impactItems(latest).every(item => currentImpactDecision(latest, item))) return;
      if (saveProblem({ ...latest, impactAssessment: { items:{}, ...latest.impactAssessment, approved: true } })) {
        renderMandatoryTasks(problemState());
        updateStatus();
      } else {
        message.textContent = 'Athena could not save the impact assessment approval.';
      }
    });
    const exportButton = taskAction('Export impact assessment', () => openHandoverDialog(problemState()));
    exportButton.className = 'handover-export-button';
    const tickets = taskAction('Export work tickets', () => {
      const current = problemState();
      const item = selectedProblem();
      const expansion = enabled(current,'workflow')?currentExpansion(current):null;
      const reviews = expansion && current.acceptanceReview?.source === acceptanceReviewSource(expansion)
        ? current.acceptanceReview.decisions : [];
      window.workTickets({
        id:item.id, name:useCaseName(item), capability:assignedCapability(current)?.name,
        approved:impactAssessmentApproved(current),
        stories:storiesOf(current).map(s=>({...s,line:storyText(s)})), brief:enabled(current,'workflow')?current.brief:'',
        saveVersion:()=>saveVersion('Jira CSV export').number,
        questionsForReview:current.storyQuestions || [],
        nfr:enabled(current,'nfr')?current.nfrText:'',
        criteria:liveCriteria(current)?.items ?? expansion?.criteria.filter(c=>!reviews.some(r=>r.scenarioId===c.scenarioId && r.status==='rejected')),
        rules:enabled(current,'rules')?[...(expansion?.rules || []),...(current.rulesText || '').split('\n').filter(Boolean).map(statement=>({statement,scenarioId:'Use case'}))]:[]
      });
    });
    pendingArea.append(message, approve, exportButton, tickets);
    updateStatus();
  }

  function openHandoverDialog(state) {
    if (requesting || !selectedProblem()) return;
    const dialog = byId('handover-dialog');
    const summary = byId('handover-summary');
    const status = byId('handover-status');
    const download = byId('handover-download');
    const item = selectedProblem();
    const {assessment}=versionData(item,state);
    const name = useCaseName(item);
    const modelList = assessment.filter(model => model.available).map(model => model.title).join(', ');
    summary.textContent = name + ' · ZIP with the handover summary, use-case data' +
      (modelList ? ', and saved diagrams for ' + modelList : '') + '.';
    status.textContent = '';
    download.disabled = false;
    download.onclick = () => {
      download.disabled = true;
      try {
        const version=saveVersion('Impact assessment export');
        downloadVersion(version);
        status.textContent = recordExport(item.id,null,'Impact ZIP') ? 'Handover ZIP downloaded.' : 'ZIP downloaded but handover status could not be saved.';
      } catch (error) {
        status.textContent = 'Could not prepare the handover ZIP. ' + error.message;
      } finally {
        download.disabled = false;
      }
    };
    dialog.showModal();
  }

  function handoverWorkflowSvg(record, savedLayout) {
    const diagram = withBoundaryNodes(record);
    const ranks = diagram.steps.map(() => 0);
    for (const edge of [...diagram.edges].sort((a, b) => a.from - b.from)) {
      ranks[edge.to - 1] = Math.max(ranks[edge.to - 1], ranks[edge.from - 1] + 1);
    }
    const plan = planWorkflowRoutes(diagram.edges, ranks);
    const wrap = value => value.match(/.{1,27}(?:\s|$)|\S{1,27}/g)?.map(line => line.trim()) ?? [];
    const labels = diagram.steps.map(step => wrap(step.label));
    const rows = ranks.map((rank, index) => ranks.flatMap((item, id) => item === rank ? [id] : []));
    const activeLayout = savedLayout?.key === workflowLayoutKey(record) ? savedLayout : null;
    const width = Math.max(activeLayout?.width ?? 0, 130 + Math.max(...rows.map(row => row.length)) * 240 +
      (plan.left + plan.right) * 14);
    const rowOffsets = [30];
    const boxHeight = index => ['start', 'end'].includes(diagram.steps[index].kind) ? 22 : 40 + 16 * labels[index].length;
    for (let rank = 0; rank < plan.gaps.length; rank++) {
      const heights = ranks.flatMap((item, index) => item === rank ? [boxHeight(index)] : []);
      rowOffsets.push(rowOffsets[rank] + Math.max(...heights) + Math.max(58, 28 * plan.gaps[rank] + 24));
    }
    const boxes = diagram.steps.map((step, index) => {
      const row = rows[index], boundary = step.kind === 'start' || step.kind === 'end';
      const key = step.kind === 'start' ? 'start' : step.layoutKey ?? index;
      const [dx, dy] = activeLayout?.positions?.[key] ?? [0, 0];
      const boxWidth = boundary ? 22 : 200;
      const top = Math.max(16, rowOffsets[ranks[index]] + dy);
      const center = width / 2 + (row.indexOf(index) - (row.length - 1) / 2) * 240;
      const left = Math.max(16, Math.min(width - boxWidth - 16, center - boxWidth / 2 + dx));
      return { left, top, bottom: top + boxHeight(index), width: boxWidth };
    });
    const height = Math.max(...boxes.map(box => box.bottom)) + 45;
    const svg = svgElement('svg', { width, height, viewBox: '0 0 ' + width + ' ' + height });
    svg.append(svgElement('rect', { width, height, fill: '#fafbfe' }));
    const automatic = workflowRoutes(diagram, boxes, ranks, plan, width);
    const routes = activeLayout || record.edges.some(edge => edge.fromSide || edge.toSide)
      ? manualWorkflowRoutes(automatic, diagram, boxes, width, height, activeLayout?.bends ?? {}) : automatic;
    function text(value, x, y, size) {
      if (!value) return;
      const node = svgElement('text', { x, y, 'text-anchor': 'middle', fill: '#172239',
        'font-family': 'system-ui, sans-serif', 'font-size': size });
      node.textContent = value;
      svg.append(node);
    }
    diagram.edges.forEach((edge, index) => {
      const route = routes[index];
      const tip = route.points.at(-1);
      const direction = route.toDirection ?? [0, -1];
      const base = moveFromEndpoint(tip, direction, 7);
      const [dx, dy] = [-direction[1] * 4, direction[0] * 4];
      svg.append(svgElement('path', { fill: 'none', stroke: '#65789a', 'stroke-width': 1.5,
        d: workflowRoutePath(route, routes) + ' M ' + (base[0] - dx) + ' ' + (base[1] - dy) +
          ' L ' + tip.join(' ') + ' L ' + (base[0] + dx) + ' ' + (base[1] + dy) }));
      const [lx, ly] = activeLayout?.labels?.[index - 1] ?? [0, 0];
      const [cx, cy] = activeLayout?.comments?.[index - 1] ?? [0, 0];
      text(edge.label, route.labelX + lx, route.labelY - 6 + ly, 11);
      text(edge.comment, route.labelX + cx, route.labelY + 13 + cy, 11);
    });
    diagram.steps.forEach((step, index) => {
      const box = boxes[index], center = box.left + box.width / 2;
      if (step.kind === 'start' || step.kind === 'end') {
        svg.append(svgElement('circle', { cx: center, cy: box.top + 11, r: 10, fill: '#fafbfe', stroke: '#526689' }));
        if (step.kind === 'end') text('×', center, box.top + 15, 14);
        return;
      }
      svg.append(svgElement('rect', { x: box.left, y: box.top, width: box.width, height: box.bottom - box.top,
        rx: 8, fill: step.kind === 'decision' ? '#fff2cd' : '#fff', stroke: '#8799b8' }));
      text(step.role, center, box.top + 17, 11);
      labels[index].forEach((line, n) => text(line, center, box.top + 34 + n * 16, 13));
    });
    return new XMLSerializer().serializeToString(svg);
  }

  function impactThumbnail(item) {
    const model = item.model;
    const svg = svgElement('svg', { viewBox: '0 0 240 128', role: 'img', 'aria-label': item.title + ' thumbnail' });
    function rect(x, y, width, height, fill) {
      svg.append(svgElement('rect', { x, y, width, height, rx: 3, fill, stroke: '#7486a4' }));
    }
    function line(x1, y1, x2, y2, dashed = false) {
      svg.append(svgElement('line', { x1, y1, x2, y2, stroke: '#7486a4',
        'stroke-dasharray': dashed ? '3 2' : 'none' }));
    }
    function text(value, x, y, length = 20) {
      const label = svgElement('text', { x, y, 'text-anchor': 'middle', fill: '#172239', 'font-size': 8 });
      label.textContent = String(value).length > length ? String(value).slice(0, length - 1) + '…' : value;
      svg.append(label);
    }
    if(item.key==='mockup' && model.spectrum) return spectrum(model,model.states.find(s=>s.kind==='spectrum')?false:model.states[0]?.kind==='setup'?model.states[0]:false);
    if (item.key === 'mockup') {
      const state = model.states[0];
      rect(22, 8, 196, 112, '#ffffff');
      rect(22, 8, 196, 23, '#dfe7f4');
      text(model.title, 120, 23, 30);
      state.rows.slice(0, 4).forEach((row, index) => {
        text(row.label, 78, 45 + index * 13, 17);
        text(row.value, 171, 45 + index * 13, 15);
      });
      if (state.primaryAction) {
        rect(113, 91, 95, 20, '#e6dcff');
        text(state.primaryAction, 160, 104, 17);
      }
    } else if (item.key === 'messaging') {
      const participants = model.participants;
      const x = name => (participants.indexOf(name) + 0.5) * 240 / participants.length;
      const width = Math.min(66, 200 / participants.length);
      for (const name of participants) {
        line(x(name), 27, x(name), 119, true);
        rect(x(name) - width / 2, 7, width, 20, '#dfe7f4');
        text(name, x(name), 20, Math.max(5, Math.floor(width / 4)));
      }
      model.flows[0].messages.slice(0, 5).forEach((message, index) => {
        const from = x(message.from), to = x(message.to), y = 43 + index * 17;
        line(from, y, to, y, message.kind === 'response');
        line(to, y, to + (to > from ? -4 : 4), y - 3);
        text(message.label, (from + to) / 2, y - 4, 18);
      });
    } else {
      const workflow = item.key === 'workflow';
      const nodes = workflow ? model.steps : model.entities;
      const edges = workflow ? model.edges.map(edge => [edge.from - 1, edge.to - 1])
        : model.relationships.map(edge => [nodes.findIndex(node => node.name === edge.from),
          nodes.findIndex(node => node.name === edge.to)]);
      const ranks = nodes.map((_, index) => workflow ? 0 : Math.floor(index / 3));
      if (workflow) {
        for (const [from, to] of [...edges].sort((a, b) => a[0] - b[0])) ranks[to] = Math.max(ranks[to], ranks[from] + 1);
      }
      const rows = Math.max(...ranks) + 1;
      const points = nodes.map((_, index) => {
        const row = ranks[index];
        const inRow = ranks.flatMap((rank, number) => rank === row ? [number] : []);
        return { x: (inRow.indexOf(index) + 0.5) * 240 / inRow.length,
          y: (row + 0.5) * 128 / rows, width: Math.min(82, 212 / inRow.length), height: Math.min(19, 105 / rows) };
      });
      for (const [from, to] of edges) {
        if (points[from] && points[to]) line(points[from].x, points[from].y, points[to].x, points[to].y);
      }
      points.forEach(({ x, y, width, height }, index) => {
        rect(x - width / 2, y - height / 2, width, height, '#edf2fb');
        if (height >= 10) text(nodes[index].name ?? nodes[index].label, x, y + 3, Math.floor(width / 4));
      });
    }
    return svg;
  }

  function renderRelatedModel(state, view) {
    const model = state[view + 'Model'];
    const answers = state[view + 'Answers'] ?? [];
    const heading = element('h2', modelTitles[view]);
    heading.id = view + '-title';
    heading.tabIndex = -1;
    const message = element('p', modelStatus, requesting ? 'triage-progress' : '');
    message.setAttribute('role', 'status');
    pendingArea.append(heading, element('p', useCaseName(selectedProblem())), relatedModelLinks(), message);
    const row = element('li');
    row.dataset.status = model ? 'done' : 'next';
    const mark = element('span', model ? '✓' : '●', 'workflow-task-mark');
    mark.setAttribute('aria-hidden', 'true');
    row.append(mark, taskAction('Build model',
      () => buildRelatedModel(state, view)), element('span', model ? '' : 'Next', 'workflow-task-next'));
    if (requesting) row.append(element('span', modelStatus, 'triage-progress workflow-task-progress'));
    const tasks = [row];
    if (model?.openQuestions.length || answers.length) {
      const update = element('li');
      const done = !model?.openQuestions.length && answers.every(item => item.applied);
      update.dataset.status = done ? 'done' : 'next';
      const mark = element('span', done ? '✓' : '●', 'workflow-task-mark');
      mark.setAttribute('aria-hidden', 'true');
      update.append(mark, taskAction('Update model', () => {
        const latest = problemState();
        if (latest[view + 'Answers']?.some(item => !item.applied)) {
          buildRelatedModel(latest, view, true);
        } else {
          const question = byId(view + '-questions')?.querySelector('textarea');
          if (question) {
            question.focus();
            question.scrollIntoView({ block: 'center' });
          } else {
            byId(view + '-title')?.focus();
          }
        }
      }));
      tasks.push(update);
    }
    byId('workflow-task-list').replaceChildren(...tasks);
    if (!model) return;

    pendingArea.append(view === 'messaging' ? messagingSequenceDiagram(model) : informationClassDiagram(model, view));
    if (view !== 'messaging') {
      const glossary = element('details', '', 'information-glossary');
      glossary.append(element('summary', view === 'component' ? 'Component responsibilities' : 'Class and attribute definitions'));
      for (const item of model.entities) {
        glossary.append(element('h4', item.name), element('p', item.description));
        const attributes = element('dl');
        for (const attribute of item.attributes) {
          attributes.append(element('dt', attribute.name), element('dd', attribute.description));
        }
        glossary.append(attributes);
    }
    pendingArea.append(glossary);
    }
    if (model.openQuestions.length) pendingArea.append(relatedModelQuestions(state, model, view));
    const applied = answers.filter(item => item.applied);
    if (applied.length) {
      const details = element('details', '', 'information-glossary');
      details.append(element('summary', 'Applied ' + view + ' decisions'));
      const list = element('dl');
      for (const item of applied) list.append(element('dt', item.question), element('dd', item.answer));
      details.append(list);
      pendingArea.append(details);
    }
  }

  function informationQuestions(state, model) {
    const section = element('section');
    section.id = view + '-questions';
    section.className = 'related-model-questions';
    section.append(element('h3', 'Open ' + view + ' questions'),
      element('p', 'Answer the questions you can, then select Update model under Tasks beside Ask Athena.'));
    const itemId = selectedProblem()?.id;
    for (const question of model.openQuestions) {
      const key = decisionKey(question);
      const saved = state[view + 'Answers']?.find(item => decisionKey(item.question) === key);
      const answer = field(question, saved?.answer ?? '', true, 1200);
      answer.input.readOnly = requesting;
      const status = element('p', saved?.answer ? 'Answer saved. Ready to update.' : '');
      status.setAttribute('role', 'status');
      answer.input.addEventListener('change', () => {
        const latest = problemState();
        if (requesting || selectedProblem()?.id !== itemId || latest[view + 'Model'] !== model) return;
        const value = answer.input.value.trim();
        const answers = latest[view + 'Answers'] ?? [];
        if (value === (answers.find(item => decisionKey(item.question) === key)?.answer ?? '')) return;
        const next = answers.filter(item => decisionKey(item.question) !== key);
        if (value) next.push({ question, answer: value, applied: false });
        status.textContent = saveProblem({ ...latest, [view + 'Answers']: next })
          ? (value ? 'Answer saved. Ready to update.' : 'Answer cleared.')
          : 'Athena could not save this answer. Try again.';
      });
      section.append(answer.wrapper, status);
    }
    return section;
  }

  function informationClassDiagram(model, view) {
    const section = element('section', '', 'information-class-diagram');
    section.id = 'information-entities';
    const title = view === 'component' ? 'UML component diagram' : 'UML class diagram';
    const heading = element('h3', title);
    const viewport = element('div', '', 'information-diagram-scroll');
    viewport.tabIndex = 0;
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', title);
    const canvas = element('div', '', 'information-diagram-canvas');
    const boxWidth = 230;
    const gap = 96;
    const padding = 24;
    const stride = boxWidth + gap;
    const width = model.entities.length * stride - gap + padding * 2;
    canvas.style.width = width + 'px';

    const classes = element('div', '', 'information-classes');
    for (const item of model.entities) {
      const card = element('section', '', 'information-class');
      if (view === 'component') card.append(element('div', '«component»', 'component-stereotype'));
      card.append(element('h4', item.name));
      const attributes = element('ul');
      for (const attribute of item.attributes) {
        attributes.append(element('li', attribute.type ? attribute.name + ': ' + attribute.type : attribute.name));
      }
      if (item.attributes.length) card.append(attributes);
      classes.append(card);
    }

    const indexes = new Map(model.entities.map((item, index) => [item.name, index]));
    const associations = model.relationships.filter(relation => indexes.has(relation.from) && indexes.has(relation.to));
    if (associations.length) {
      const height = 36 + associations.length * 40;
      const graph = svgElement('svg', { width, height, viewBox: '0 0 ' + width + ' ' + height,
        class: 'information-associations', role: 'img', 'aria-label': 'Associations and multiplicities' });
      const counts = new Map();
      for (const { from, to } of associations) {
        counts.set(from, (counts.get(from) ?? 0) + 1);
        counts.set(to, (counts.get(to) ?? 0) + 1);
      }
      const used = new Map();
      function port(name) {
        const order = (used.get(name) ?? 0) + 1;
        used.set(name, order);
        return padding + indexes.get(name) * stride + boxWidth * order / (counts.get(name) + 1);
      }
      function label(value, x, y, kind) {
        if (!value || value === 'unknown') return;
        const text = svgElement('text', { x, y, class: kind, 'text-anchor': 'middle' });
        text.textContent = value;
        graph.append(text);
      }
      associations.forEach((relation, index) => {
        const from = port(relation.from);
        const to = port(relation.to);
        const lane = 25 + index * 40;
        const path = svgElement('path', { d: 'M ' + from + ' ' + height + ' V ' + lane +
          ' H ' + to + ' V ' + height + (view === 'component' ? ' m -4 -6 l 4 6 l 4 -6' : ''),
          'stroke-dasharray': view === 'component' ? '5 3' : 'none' });
        const description = svgElement('title');
        description.textContent = relation.from + ' ' + relation.label + ' ' + relation.to;
        path.append(description);
        graph.append(path);
        label(relation.label, (from + to) / 2, lane - 7, 'information-association-label');
        label(relation.fromMultiplicity, from, height - 9, 'information-multiplicity');
        label(relation.toMultiplicity ?? relation.multiplicity, to, height - 9, 'information-multiplicity');
      });
      canvas.append(graph);
    }
    canvas.append(classes);
    viewport.append(canvas);
    section.append(heading, viewport);
    return section;
  }

  function messagingSequenceDiagram(model) {
    const section = element('section', '', 'information-class-diagram');
    section.append(element('h3', 'UML sequence diagram'));
    const select = element('select');
    const label = element('label', 'Message flow');
    label.append(select);
    model.flows.forEach((flow, index) => {
      const option = element('option', flow.title);
      option.value = String(index);
      select.append(option);
    });
    const viewport = element('div', '', 'information-diagram-scroll');
    viewport.tabIndex = 0;
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', 'UML sequence diagram');
    function draw() {
      const flow = model.flows[Number(select.value)];
      const participants = model.participants.filter(name => flow.messages.some(message => message.from === name || message.to === name));
      const gap = 230;
      const width = participants.length * gap + 48;
      const height = flow.messages.length * 64 + 96;
      const diagram = svgElement('svg', { width, height, viewBox: '0 0 ' + width + ' ' + height,
        class: 'messaging-sequence', role: 'img', 'aria-label': flow.title });
      const centers = new Map(participants.map((name, index) => [name, 24 + gap * (index + 0.5)]));
      for (const [name, x] of centers) {
        diagram.append(svgElement('rect', { x: x - 103, y: 12, width: 206, height: 42 }),
          svgElement('line', { x1: x, y1: 54, x2: x, y2: height - 14, 'stroke-dasharray': '5 5' }));
        const text = svgElement('text', { x, y: 38, 'text-anchor': 'middle' });
        text.textContent = name;
        diagram.append(text);
      }
      flow.messages.forEach((message, index) => {
        const from = centers.get(message.from), to = centers.get(message.to);
        const y = 88 + index * 64;
        const self = from === to;
        const tail = self ? to + 8 : to + (to > from ? -8 : 8);
        const path = self ? 'M ' + from + ' ' + y + ' h 48 v 18 H ' + to : 'M ' + from + ' ' + y + ' H ' + to;
        const arrowY = y + (self ? 18 : 0);
        diagram.append(svgElement('path', { d: path, 'stroke-dasharray': message.kind === 'response' ? '5 4' : 'none' }),
          svgElement('path', { d: 'M ' + tail + ' ' + (arrowY - 4) + ' L ' + to + ' ' + arrowY + ' L ' + tail + ' ' + (arrowY + 4) }));
        const text = svgElement('text', { x: self ? from + 8 : (from + to) / 2,
          y: y - 8, 'text-anchor': self ? 'start' : 'middle' });
        text.textContent = message.label;
        const full = svgElement('title');
        full.textContent = message.from + ' → ' + message.to + ' · ' + message.label;
        text.append(full);
        diagram.append(text);
      });
      viewport.replaceChildren(diagram);
    }
    select.addEventListener('change', draw);
    section.append(label, viewport);
    draw();
    return section;
  }

  async function requestRelatedModel(state, view, expansion, message) {
    const modelKey = view + 'Model', answersKey = view + 'Answers', label = view + ' model';
    const response = await fetch('/api/diagnostic', {
      method: 'POST',
      signal: AbortSignal.timeout(55000),
      headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
      body: JSON.stringify({ phase: view + '-model', message,
        context: { useCase: useCaseName(selectedProblem()), brief: enabled(state,'workflow')?state.brief:'', evaluation: enabled(state,'workflow')?state.evaluation:undefined,
          ...storyContext(state),criteria:liveCriteria(state)?.items,
          diagram: enabled(state,'workflow')?expansion?.workflow ?? state.diagram:null,
          scenarios: enabled(state,'workflow')?state.triage?.scenarios.filter(item => item.disposition === 'retained') ?? []:[],
          rules: enabled(state,'workflow') && enabled(state,'rules')?expansion?.rules ?? []:[], currentModel: state[modelKey],
          informationModel: !enabled(state,'information') || view === 'information' ? undefined : state.informationModel,
          componentModel: enabled(state,'component') && view === 'messaging' ? state.componentModel : undefined,
          decisionAnswers: (state[answersKey] ?? []).map(({ question, answer }) => ({ question, answer })) } })
    });
    const model = await response.json().catch(() => null);
    if (!response.ok || !(view === 'messaging' ? model?.participants?.length : model?.entities?.length)) {
      throw new Error(model?.error || 'Athena could not build the ' + label + '. Try again.');
    }
    const answers = (state[answersKey] ?? []).map(item => ({ ...item, applied: true }));
    const answered = new Set(answers.map(item => decisionKey(item.question)));
    model.openQuestions = model.openQuestions.filter(question => !answered.has(decisionKey(question)));
    return { model, answers };
  }

  async function buildRelatedModel(state, view, updating = false) {
    const modelKey = view + 'Model';
    const answersKey = view + 'Answers';
    const label = view + ' model';
    if (requesting || problemState() !== state) return;
    const evidence=storiesOf(state).length || (enabled(state,'workflow') && state.diagram);
    if (!accessField.value || !evidence) {
      modelStatus = !evidence ? 'Add a User Story or select a saved workflow first.'
        : 'Enter the AI access code under Project to build this model.';
      render();
      byId(view + '-title')?.focus();
      return;
    }
    const expansion = currentExpansion(state);
    requesting = true;
    modelStatus = updating ? 'Athena is updating the ' + label + '…' : 'Athena is building the ' + label + '…';
    try {
      render();
      const result = await requestRelatedModel(state, view, expansion, updating
        ? 'Update the ' + label + ' using the saved answers.' : 'Draft the logical ' + label + ' for this use case.');
      const { model, answers } = result;
      if (!saveProblem({ ...state, [modelKey]: model, [answersKey]: answers })) throw new Error('Athena could not save the ' + label + '.');
      modelStatus = updating ? modelTitles[view] + ' updated and saved.' : 'Draft ' + label + ' saved with this use case.';
    } catch (error) {
      const reason = error.name === 'TimeoutError' ? 'Athena timed out. Try this task again.' : error.message;
      modelStatus = state[modelKey] ? reason + ' The saved model is still shown.' : reason;
    } finally {
      requesting = false;
      render();
      byId(view + '-title')?.focus();
    }
  }

  function renderMockups(state) {
    const reference = state.mockupStyleReference;
    const file = element('input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/webp';
    file.hidden = true;

    const task = element('li');
    task.dataset.status = reference ? 'done' : 'next';
    const mark = element('span', reference ? '✓' : '●', 'workflow-task-mark');
    mark.setAttribute('aria-hidden', 'true');
    const upload = taskAction('Upload style guide', () => file.click());
    upload.title = reference ? 'Replace the style reference' : 'Choose a screenshot as a style reference';
    task.append(mark, upload, element('span', reference ? '' : 'Next', 'workflow-task-next'));
    const scope = element('details', '', 'mockup-scope');
    const scopeHeading = element('summary', 'Mockup scope');
    scope.append(scopeHeading);
    const build = element('li');
    build.dataset.status = state.mockupDraft ? 'done' : 'next';
    const buildMark = element('span', state.mockupDraft ? '✓' : '●', 'workflow-task-mark');
    buildMark.setAttribute('aria-hidden', 'true');
    build.append(buildMark, taskAction('Build mockup', () => {
      if (state.mockupDraft) {
        byId('mockup-preview-title').scrollIntoView({ block: 'start' });
        byId('mockup-preview-title').focus();
      } else {
        buildMockup(state);
      }
    }), element('span', state.mockupDraft ? '' : 'Next', 'workflow-task-next'));
    if(!reference && !enabled(state,'workflow')) {
      task.removeAttribute('data-status');
      task.replaceChildren(element('span'),upload,element('span','Optional'));
    }
    const tasks = [task, build];
    if (state.mockupDraft) {
      const rebuild = element('li');
      rebuild.append(element('span', '●', 'workflow-task-mark'), taskAction('Rebuild mockup', () => buildMockup(state)));
      tasks.push(rebuild);
    }
    byId('workflow-task-list').replaceChildren(...tasks);
    byId('workflow-edit-controls').append(taskAction(enabled(state,'workflow')?'Back to workflow':'Back to User Stories', () => goModel(enabled(state,'workflow')?'workflow':'stories')), file);

    const title = element('h2', 'Mockups');
    title.id = 'mockups-title';
    title.tabIndex = -1;
    pendingArea.append(title, element('p', useCaseName(selectedProblem())), relatedModelLinks());
    const caseId=selectedProblem().id;
    const tools=element('div');
    tools.style.cssText='margin:18px 0 8px;display:flex;align-items:end;gap:12px;flex-wrap:wrap';
    const modelLabel=element('label','Mockup model');
    modelLabel.style.cssText='display:grid;gap:6px;font-weight:600';
    const select=element('select');
    select.id='mockup-model';
    for(const [id,name] of designModels) select.add(new Option(name,id));
    select.value=designModel(state);
    select.disabled=requesting;
    select.onchange=()=>designChoices.set(caseId,select.value);
    modelLabel.append(select);
    const generate=element('button',state.mockupDraft?'Rebuild with selected model':'Build with selected model','primary');
    generate.type='button';
    generate.disabled=requesting;
    generate.onclick=()=>buildMockup(state);
    tools.append(modelLabel,generate);
    pendingArea.append(tools,element('small','For this use case’s mockups only. Building uses your OpenAI API account. Costs and access vary by model.'));
    const message = element('p', styleReferenceMessage, 'mockup-upload-status');
    message.setAttribute('role', 'status');
    pendingArea.append(message);
    if(needsSpectrum(state) && storiesOf(state).length){
      const local=element('details');
      local.append(element('summary','Check current requirements · '+storiesOf(state).length+' stories'));
      local.ontoggle=()=>{
        if(!local.open || local.children.length>1)return;
        local.append(element('p','Local review of saved requirements. This does not change your mockup.'));
        for(const story of storiesOf(state)){
          const card=element('article','','tile');
          card.append(element('strong',story.id),element('p',storyText(story)));
          for(const q of decisions(state).filter(q=>q.storyId===story.id && q.answer))
            card.append(element('p',q.answer));
          for(const c of liveCriteria(state)?.items || []) if(c.storyIds.includes(story.id))
            card.append(element('p',c.id+' · '+c.then));
          local.append(card);
        }
      };
      pendingArea.append(local);
    }
    if(state.mockupDraft?.spectrum && state.mockupDraft.sourceKey!==mockupKey(state,currentExpansion(state)))
      pendingArea.append(element('p','This preview predates the current requirements or has no coverage record. Select Rebuild mockup to refresh it.'));
    if(state.mockupDraft){
      const current=state.mockupDraft;
      const prior=previousDesigns.get(caseId);
      const preview=element('div');
      if(prior && prior.current===current){
        const toggle=element('button','View previous · '+designLabel(prior.old));
        toggle.type='button';
        let previous=false;
        toggle.onclick=()=>{
          previous=!previous;
          toggle.textContent=previous?'Return to latest · '+designLabel(current):'View previous · '+designLabel(prior.old);
          preview.replaceChildren(mockupPreview(previous?prior.old:current));
        };
        tools.append(toggle);
        pendingArea.append(element('small','Compare during this session. Saving and exporting use the latest draft.'));
      }
      preview.append(mockupPreview(current));
      pendingArea.append(preview);
    }
    if(needsSpectrum(state) && !state.mockupDraft?.spectrum) {
      const preview=element('button',reference?'Build spectrum from style guide':'Use spectrum analyser layout','primary');
      preview.disabled=requesting;
      preview.onclick=()=>{
        if(reference || accessField.value) return buildMockup(state);
        const mockupDraft={title:'Spectrum analyser',spectrum:{},states:analyserStates([])};
        if(saveProblem({...state,mockupDraft,impactAssessment:{items:{},...state.impactAssessment,approved:false}})) render();
      };
      pendingArea.append(preview,element('p',reference?'Use your guide for the plot and trace colours. Values are illustrative.':'Preview sample curves or upload a style guide first.'));
    }
    if (reference) {
      const figure = element('figure', '', 'mockup-reference');
      const image = element('img');
      image.src = reference.dataUrl;
      image.alt = 'Style reference for ' + useCaseName(selectedProblem());
      figure.append(image, element('figcaption', reference.name));
      pendingArea.append(figure);
    } else {
      pendingArea.append(element('p', 'Upload a screenshot of the screen you’re changing or an existing screen whose style you want to follow.'));
    }
    const isVoucherUseCase = useCaseName(selectedProblem()) === 'Redeem Voucher';
    if(storiesOf(state).length) scope.append(element('p','Based on '+storiesOf(state).map(s=>s.id).join(', ')));
    if (isVoucherUseCase && enabled(state,'workflow')) {
      scope.append(element('p', 'Proposed screen: the waiter’s bill or payment screen.'),
        element('p', 'Start with voucher entry and a valid voucher showing the discount and revised total before payment.'));
    }
    const scenarios = state.triage?.scenarios.filter(item => item.disposition === 'retained') ?? [];
    if (enabled(state,'workflow') && state.triage?.confirmed && scenarios.length) {
      scope.append(element('h3', 'Approved scenarios to consider'));
      const list = element('ul');
      for (const scenario of scenarios) list.append(element('li', scenario.id + ' · ' + scenario.title));
      scope.append(list);
    }
    scope.append(element('p', reference ? 'Style reference: ' + reference.name : 'You can add a style reference from Upload style guide.'));
    pendingArea.append(scope);
    file.addEventListener('change', async () => {
      const selectedFile = file.files[0];
      if (!selectedFile || requesting) return;
      requesting = true;
      upload.disabled = true;
      message.textContent = 'Preparing the style reference…';
      try {
        const reference = await prepareStyleReference(selectedFile);
        if (problemState() === state && saveProblem({ ...state, mockupStyleReference: reference, mockupDraft: null })) {
          styleReferenceMessage = 'Style reference saved with this use case.';
        } else {
          throw new Error('Athena could not save the style reference. Try a smaller image.');
        }
      } catch (error) {
        styleReferenceMessage = error.message;
      } finally {
        requesting = false;
        render();
        byId('mockups-title')?.focus();
      }
    });
  }

  function mockupKey(state,expansion){
    const raw=JSON.stringify([storyContext(state),liveCriteria(state)?.items,state.enabledModels,
      enabled(state,'workflow') && [state.brief,state.diagram,state.triage,expansion?.workflow,expansion?.criteria,expansion?.rules]]);
    let hash=2166136261;
    for(let i=0;i<raw.length;i++) hash=Math.imul(hash^raw.charCodeAt(i),16777619);
    return raw.length+'-'+hash;
  }

  async function requestMockup(state, expansion, message) {
    const modelId=designModel(state);
    const response = await fetch('/api/diagnostic', {
      method: 'POST',
      signal: AbortSignal.timeout(150000),
      headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
      body: JSON.stringify({ phase: 'mockup', modelId, message,
        context: { spectrumLayout:needsSpectrum(state) || !!state.mockupDraft?.spectrum, useCase: useCaseName(selectedProblem()), brief: enabled(state,'workflow')?state.brief:'',
          ...storyContext(state),criteria:liveCriteria(state)?.items,
          workflowCriteria:enabled(state,'workflow')?expansion?.criteria:undefined,
          diagram: enabled(state,'workflow')?expansion?.workflow ?? state.diagram:null,
          scenarios: enabled(state,'workflow')?state.triage?.scenarios.filter(item => item.disposition === 'retained') ?? []:[],
          rules: enabled(state,'workflow') && enabled(state,'rules')?expansion?.rules ?? []:[], currentMockup: (needsSpectrum(state) || state.mockupDraft?.spectrum) ? undefined : state.mockupDraft, styleReference: state.mockupStyleReference?.dataUrl } })
    });
    const mockupDraft = await response.json().catch(() => null);
    if (!response.ok || !mockupDraft?.states?.length) {
      throw new Error(mockupDraft?.error || 'Athena could not build the mockup. Try again.');
    }
    if(mockupDraft.modelId!==modelId)throw Error('Could not verify the selected model. Refresh Athena and retry.');
    if(needsSpectrum(state) || state.mockupDraft?.spectrum) {
      mockupDraft.spectrum ??= {plot:mockupDraft.style?.panel,mix:mockupDraft.accent};
      const ids=storiesOf(state).map(s=>s.id);
      if(!mockupDraft.states.every(s=>s.kind && Array.isArray(s.storyIds) && Array.isArray(s.rows)))
        throw Error('The server returned an older mockup format. Refresh Athena and retry.');
      for(const screen of mockupDraft.states) screen.storyIds=[...new Set(screen.storyIds.filter(id=>ids.includes(id)))];
      mockupDraft.missing=ids.filter(id=>!mockupDraft.states.some(s=>s.storyIds.includes(id)));
      mockupDraft.storyCount=ids.length;
      mockupDraft.sourceKey=mockupKey(state,expansion);
    }
    return mockupDraft;
  }

  async function buildMockup(state,instruction='Build a draft mockup with selectable screen states.') {
    if (requesting || problemState() !== state) return;
    if(!enabled(state,'workflow') && !storiesOf(state).length) {
      styleReferenceMessage='Add a User Story before building a mockup.';
      render();return;
    }
    if (!accessField.value) {
      styleReferenceMessage = 'Enter the AI access code under Project to build the mockup.';
      render();
      return;
    }
    const expansion = currentExpansion(state);
    requesting = true;
    styleReferenceMessage = 'Building with '+designModels.get(designModel(state))+'…';
    render();
    byId('mockups-title').scrollIntoView({ block: 'start' });
    let saved=false;
    try {
      const mockupDraft = await requestMockup(state, expansion, instruction);
      if (problemState() !== state || !saveProblem({ ...state, mockupDraft, impactAssessment:{items:{},...state.impactAssessment,approved:false} })) throw new Error('Athena could not save the draft mockup.');
      saved=true;
      if(state.mockupDraft) previousDesigns.set(selectedProblem().id,{old:state.mockupDraft,current:problemState().mockupDraft});
      styleReferenceMessage = mockupDraft.missing?.length ? 'Partial draft saved. Review the unmapped User Stories below.' : 'Draft mockup saved with this use case.';
    } catch (error) {
      styleReferenceMessage = 'Rebuild failed. '+error.message+(state.mockupDraft?' The previous draft is unchanged.':'');
    } finally {
      requesting = false;
      render();
      byId('mockups-title')?.scrollIntoView({block:'start'});
    }
    return saved;
  }

  function analyserStates(states, automaticMix=false) {
    const empty = {rows:[],scenarioIds:[]};
    const setup = states.length > 1 ? states[0] : empty;
    const selectors = setup.rows.filter(row => /^(select|choose|pick|browse|load) /i.test(row.label) &&
      (!automaticMix || /reference/i.test(row.label)));
    if(automaticMix) selectors.splice(1);
    const rows = selectors.length && !/^load tracks$/i.test(setup.primaryAction)
      ? selectors : [{label:'Select reference track',value:'No reference track selected'}];
    const result = states.length > 1 ? states[1] : states[0] ?? empty;
    return [
      {title:'Reference track',rows,scenarioIds:setup.scenarioIds,primaryAction:rows[0].label,feedback:'',fieldLabel:'',fieldValue:''},
      {...result,title:'Analysed comparison'}
    ];
  }

  function needsSpectrum(state) {
    const text=[useCaseName(selectedProblem()),...storiesOf(state).map(storyText),
      ...decisions(state).map(q=>q.answer)].join(' ');
    return /crest factor|spectrum analys[ez]r|spectrograph/i.test(text) &&
      /\b(mix|audio|song|tracks?|eq|frequency|audio plugin)\b/i.test(text);
  }

  // Illustrative spectrum only. Crest factor is a broadband, time-domain value.
  function readingPair(value){
    const parts=value.split(/\s*(?:\||\bvs\.?\s+|[,;]\s*(?=ref))\s*/i);
    if(parts.length!==2)return null;
    const clean=parts.map(v=>v.replace(/^(?:main mix(?: bus)?|my mix|mix|reference(?: track)?|ref)\s*[:=]\s*/i,'').trim());
    if(!clean.every(v=>/^[+−-]?\d/.test(v)))return null;
    return /^ref/i.test(parts[0])?clean.reverse():clean;
  }

  function crestReadings(draft){
    for(const screen of draft.states){
      for(const row of screen.rows || []){
        if(!/crest/i.test(row.label)||/threshold|short.term|range/i.test(row.label)) continue;
        const pair=readingPair(row.value);
        if(pair)return pair.map(v=>parseFloat(v.replace('−','-')).toFixed(1));
      }
    }
    return draft.states.some(s=>s.kind)?['—','—']:['10.2','12.6'];
  }

  function spectrum(draft, setup=false) {
    const theme=draft.spectrum || {};
    const hex=(value,fallback)=>/^#[a-f\d]{6}$/i.test(value)?value:fallback;
    const bg=hex(theme.plot,'#0b131e');
    function luminance(c) {
      return c.slice(1).match(/../g).reduce((n,p,i)=>{
        const v=parseInt(p,16)/255;
        return n+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      },0);
    }
    const dark=luminance(bg)<.18;
    const ink=dark?'#f1f6ff':'#111927';
    const readable=(c,d)=>{
      const a=luminance(bg)+.05,b=luminance(hex(c,d))+.05;
      return Math.max(a,b)/Math.min(a,b)>3?hex(c,d):d;
    };
    const mix=readable(theme.mix,dark?'#52e5d7':'#006282');
    const ref=readable(theme.reference,dark?'#ffb66d':'#a33b11');
    const distance=(a,b)=>Math.hypot(...[1,3,5].map(i=>parseInt(a.slice(i,i+2),16)-parseInt(b.slice(i,i+2),16)));
    const reference=distance(mix,ref)>95?ref:(dark?['#ffb66d','#52e5d7']:['#a33b11','#006282']).sort((a,b)=>distance(mix,b)-distance(mix,a))[0];
    const [mixCrest,refCrest]=crestReadings(draft);
    const svg=svgElement('svg',{viewBox:'0 0 1000 540',width:'100%',role:'img','aria-label':'Illustrative spectrum. Main mix bus crest factor '+mixCrest+' dB. Reference crest factor '+refCrest+' dB.',
      'font-family':designFont(draft.style)});
    svg.style.display='block';
    const add=(tag,attrs)=>{const n=svgElement(tag,attrs);svg.append(n);return n;};
    const text=(x,y,value,size=14,fill=ink,anchor='start',weight=500,opacity=1)=>{
      add('text',{x,y,fill,'text-anchor':anchor,'font-size':size,'font-weight':weight,opacity}).textContent=value;
    };
    const line=(x1,y1,x2,y2,opacity,stroke=ink,extra={})=>add('line',{x1,y1,x2,y2,stroke,opacity,...extra});
    const x=f=>68+900*Math.log10(f/20)/3;
    const y=db=>154-db*5;
    const lanes=setup ? (setup.rows?.length?setup.rows:analyserStates(draft.states)[0].rows) : [];
    const height=setup ? 44+lanes.length*100 : 540;
    svg.setAttribute('viewBox','0 0 1000 '+height);
    add('rect',{width:1000,height,fill:bg,rx:draft.style?.corners==='square'?0:14});
    if(setup) {
      svg.setAttribute('aria-label',lanes.map(row=>row.label+' · '+row.value).join(', '));
      lanes.forEach((row,i)=>{
        const top=30+i*100;
        add('rect',{x:28,y:top,width:272,height:84,rx:8,fill:reference});
        text(164,top+49,row.label,Math.min(20,375/row.label.length),bg,'middle',700);
        add('rect',{x:318,y:top,width:654,height:84,rx:8,fill:reference,'fill-opacity':.055,stroke:reference,'stroke-opacity':.55});
        for(let j=1;j<12;j++) line(318+j*54,top,318+j*54,top+84,.06);
        text(343,top+49,row.value,Math.min(19,975/(row.value.length||1)),ink,'start',500,.8);
      });
      return svg;
    }
    text(30,39,'Spectrum analyser',24,ink,'start',700);
    text(967,37,'ILLUSTRATIVE DATA',12,ink,'end',650,.75);
    line(30,56,970,56,.2);
    text(32,85,'CREST FACTOR',13,ink,'start',700);
    text(32,107,'Whole track · Peak / RMS',14,ink,'start',450,.75);
    for(const [left,name,value,color,dash] of [[296,'Main mix bus',mixCrest,mix,'none'],[636,'Reference',refCrest,reference,'9 5']]) {
      line(left,91,left+42,91,1,color,{'stroke-width':3,'stroke-dasharray':dash});
      text(left+55,97,name,17,color,'start',650);
      text(left+248,101,value,32,color,'end',650);
      text(left+256,100,'dB',15,color);
    }
    const bands=[20,250,2000,6000,20000];
    for(const [i,name] of ['LOW','LOW MID','HIGH MID','HIGH'].entries()) {
      const a=x(bands[i]),b=x(bands[i+1]);
      add('rect',{x:a,y:124,width:b-a,height:390,fill:ink,opacity:i%2?.045:.015});
      text((a+b)/2,144,name,12,ink,'middle',650,.8);
      if(i) line(a,154,a,514,.42,ink,{'stroke-dasharray':'4 4'});
    }
    text(14,144,'dBFS',13,ink,'start',600,.8);
    for(let db=0;db>=-72;db-=6) {
      line(68,y(db),968,y(db),db%12?.08:.2);
      if(!(db%12)) text(54,y(db)+4,String(db),13,ink,'end',500,.78);
    }
    for(const f of [20,30,40,50,60,70,80,90,100,150,200,250,300,400,500,600,700,800,900,1000,1500,2000,3000,4000,5000,6000,7000,8000,9000,10000,15000,20000]){
      const major=[20,50,100,250,500,1000,2000,4000,6000,10000,20000].includes(f);
      line(x(f),154,x(f),514,major?.17:.055);
      if(major) text(x(f),533,f>=1000?f/1000+'k':String(f),13,ink,'middle',500,.85);
    }
    text(18,533,'Hz',13,ink);
    const levels=[-51,-41,-32,-25,-19,-22,-25,-23,-27,-28,-29,-26,-30,-32,-30,-34,-36,-34,-35,-32,-36,-37,-36,-39,-40,-38,-42,-44,-48,-56,-70];
    for(const [own,color] of [[true,mix],[false,reference]]) {
      const points=[];
      for(let i=0;i<=900;i++){
        const t=i/30,j=Math.min(29,Math.floor(t)),k=t-j;
        const base=levels[j]*(1-k)+levels[j+1]*k;
        const diff=4*Math.exp(-((t-4)**2)/10)-4*Math.exp(-((t-24)**2)/18)+2*Math.sin(t*1.3);
        const u=i+(own?0:87);
        const ripple=1.6*Math.sin(u*.15)+.84*Math.cos(u*.49)+.7*Math.sin(u*.82)+.45*Math.sin(u*2.1);
        points.push((68+i)+','+Math.min(513,y(base+(own?diff:0)+ripple)).toFixed(1));
      }
      const d='M'+points.join(' L');
      add('path',{d:d+' L968 514 H68 Z',fill:color,opacity:.085});
      add('path',{d,fill:'none',stroke:color,'stroke-width':2.2,'stroke-linejoin':'round','stroke-dasharray':own?'none':'9 4'});
    }
    return svg;
  }

  function designFont(style){
    return style?.font==='mono'?'ui-monospace,Consolas,monospace':style?.font==='serif'?'Georgia,serif':'system-ui,sans-serif';
  }
  function analyserPanel(screen,theme,style={}){
    const panel=element('div');
    const put=(parent,tag,value,style)=>{
      const node=element(tag,value);
      node.style.cssText=style;
      parent.append(node);
      return node;
    };
    const colour=(v,fallback)=>/^#[a-f0-9]{6}$/i.test(v)?v:fallback;
    const mix=colour(theme.mix,'#52e5d7'),ref=colour(theme.reference,'#ffbf56');
    const rows=screen.kind==='setup'?[]:screen.rows;
    const action=screen.kind!=='setup' && screen.primaryAction;
    if(!rows.length&&!screen.fieldLabel&&!action&&!screen.feedback)return panel;
    panel.style.cssText='background:#191d24;color:#eff4fa;padding:18px;border-radius:12px;display:grid;gap:12px;font:15px system-ui;overflow-wrap:anywhere';
    const line='display:grid;grid-template-columns:minmax(100px,1fr) minmax(0,2fr);align-items:center;gap:14px;background:#252c36;padding:14px;border-radius:8px';
    const gap=style.density==='compact'?8:style.density==='spacious'?22:14;
    const radius=style.corners==='square'?0:style.corners==='rounded'?16:8;
    const foreground=hex=>{
      const [r,g,b]=hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
      return .2126*r+.7152*g+.0722*b>.18?'#10131a':'#ffffff';
    };
    const surface=colour(style.background,'#191d24'),card=colour(style.panel,'#252c36');
    Object.assign(panel.style,{background:surface,color:foreground(surface),fontFamily:designFont(style),padding:gap+'px',gap:gap+'px',borderRadius:radius+'px',fontVariantNumeric:'tabular-nums'});
    if(style.arrangement==='split' && rows.length>1) panel.style.gridTemplateColumns='repeat(auto-fit,minmax(min(100%,max(310px,46%)),1fr))';
    const pill='display:inline-block;border:1px solid #738299;border-radius:6px;padding:7px 12px;margin:3px;color:inherit';

    const extent=Math.max(3,...rows.map(r=>Math.abs(parseFloat(r.value))||0));
    rows.forEach((r,index)=>{
      const row=put(panel,'div','',line);
      Object.assign(row.style,{background:card,color:foreground(card),padding:gap+'px',borderRadius:radius+'px'});
      if(style.arrangement==='split'||screen.kind==='meters')row.style.gridTemplateColumns='minmax(0,1fr)';
      put(row,'strong',r.label,'font-size:15px');
      const value=put(row,'div','','min-width:0');
      const readings=readingPair(r.value);
      if(readings && ['meters','spectrum'].includes(screen.kind)){
        value.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:10px';
        readings.forEach((v,j)=>{
          const cell=put(value,'div','','border-left:4px solid '+(j?ref:mix)+';padding-left:10px');
          put(cell,'small',j?'REFERENCE':'MAIN MIX','display:block;font-size:11px;opacity:.8');
          put(cell,'b',v,'font-size:19px');
        });
      } else if(screen.kind==='controls'){
        r.value.split('|').forEach(v=>put(value,'span',v.trim(),pill));
      } else if(screen.kind==='bands' && Number.isFinite(parseFloat(r.value))){
        const n=parseFloat(r.value),w=48*Math.abs(n)/extent;
        const bar=put(value,'div','','position:relative;height:12px;background:#131820;margin-bottom:6px');
        put(bar,'span','','position:absolute;height:100%;left:'+(n<0?50-w:50)+'%;width:'+w+'%;background:'+(n<0?ref:mix));
        put(bar,'span','','position:absolute;height:100%;left:50%;width:1px;background:white');
        put(value,'b',r.value,'display:block;text-align:center');
      } else if(screen.kind==='timeline'){
        const plot=svgElement('svg',{viewBox:'0 0 600 94',width:'100%',role:'img','aria-label':'Illustrative timeline · '+r.label});
        for(let x=0;x<=600;x+=100)plot.append(svgElement('path',{d:'M'+x+' 0v94',stroke:'#495466'}));
        [mix,ref].forEach((c,j)=>{
          const points=Array.from({length:201},(_,k)=>[3*k,52+14*Math.sin(k/14+index)+9*Math.cos(k/5+j)+6*Math.sin(k*3.25+j)+8*j].join(','));
          plot.append(svgElement('polyline',{points:points.join(' '),stroke:c,'stroke-width':2,fill:'none','stroke-dasharray':j?'6 3':'none'}));
        });
        value.append(plot);
        put(value,'div','0:00  ·  1:00  ·  2:00  ·  3:00     /     '+r.value,'color:inherit');
      } else put(value,'span',r.value,'line-height:1.5');
    });
    if(screen.fieldLabel)put(panel,'div',screen.fieldLabel+'   ·   '+screen.fieldValue,pill);
    if(screen.feedback)put(panel,'div',screen.feedback,'line-height:1.5');
    if(action)put(panel,'strong',action,pill+';justify-self:start;background:#354353;color:white');
    for(const child of panel.children) if(!child.style.gridTemplateColumns)child.style.gridColumn='1/-1';

    return panel;
  }

  function mockupPreview(draft) {
    const section = element('section', '', 'mockup-preview');
    const title = element('h3', draft.title + ' · Draft'+(draft.modelId?' · '+designLabel(draft):''));
    title.id = 'mockup-preview-title';
    title.tabIndex = -1;
    if(draft.spectrum) {
      section.style.maxWidth='1120px';
      section.append(title);
      const modern=draft.states.every(s=>s.kind);
      const screens=modern?draft.states:analyserStates(draft.states).map((s,i)=>({...s,kind:i?'spectrum':'setup'}));
      if(draft.storyCount) section.append(element('p',(draft.storyCount-draft.missing.length)+' of '+draft.storyCount+' stories mapped · '+screens.length+' screens · Illustrative data'));
      if(draft.missing?.length) section.append(element('strong','Unmapped stories: '+draft.missing.join(', ')));
      const nav=element('div');
      nav.style.cssText='display:flex;gap:6px;flex-wrap:wrap;position:static';
      section.append(nav);
      screens.forEach((screen,i)=>{
        const part=element('section');
        part.id='analyser-screen-'+i;
        const link=element('a',screen.title);
        link.href='#'+part.id;
        link.style.cssText='padding:6px 10px;border:1px solid #abb6c5;border-radius:6px;color:#432c88;background:white';
        nav.append(link);
        part.style.cssText='margin:24px 0;scroll-margin-top:120px';
        const ids=[...(screen.storyIds||[]),...(screen.scenarioIds||[])];
        part.append(element('h4',(i+1)+' · '+screen.title+(ids.length?'   ·   '+ids.join(', '):'')));
        if(screen.kind==='spectrum'||screen.kind==='setup') part.append(spectrum(draft,screen.kind==='setup'?screen:false));
        part.append(analyserPanel(screen,draft.spectrum,draft.style));
        section.append(part);
      });
      if(draft.style?.cues?.length) section.append(element('p',draft.style.cues.join(' ')));
      if(draft.openQuestion) section.append(element('p',draft.openQuestion));
      return section;
    }
    const chooser = element('select');
    const label = element('label', 'Screen state');
    label.append(chooser);
    const screen = element('div', '', 'mockup-screen');
    const style = draft.style ?? {};
    const colors = { accent: draft.accent, background: style.background ?? draft.surface,
      panel: style.panel, text: style.text, border: style.border, header: style.header,
      'header-text': style.headerText, 'action-text': style.actionText };
    for (const [name, value] of Object.entries(colors)) {
      if (/^#[0-9a-f]{6}$/i.test(value)) screen.style.setProperty('--mockup-' + name, value);
    }
    const fonts = { sans: 'system-ui, sans-serif', serif: 'Georgia, serif', mono: 'ui-monospace, monospace' };
    const corners = { square: '0px', soft: '6px', rounded: '16px' };
    const spacing = { compact: '8px', comfortable: '16px', spacious: '24px' };
    if (Object.hasOwn(fonts, style.font)) screen.style.setProperty('--mockup-font', fonts[style.font]);
    if (Object.hasOwn(corners, style.corners)) screen.style.setProperty('--mockup-radius', corners[style.corners]);
    if (Object.hasOwn(spacing, style.density)) screen.style.setProperty('--mockup-space', spacing[style.density]);
    if (style.arrangement === 'split') screen.classList.add('mockup-screen-split');
    draft.states.forEach((item, index) => {
      const option = element('option', item.title);
      option.value = String(index);
      chooser.append(option);
    });
    function showState() {
      const item = draft.states[Number(chooser.value)];
      const rows = element('dl');
      for (const row of item.rows) rows.append(element('dt', row.label), element('dd', row.value));
      const heading = element('h4', item.title);
      const summary = element('div', '', 'mockup-screen-summary');
      const actions = element('div', '', 'mockup-screen-actions');
      summary.append(rows);
      screen.replaceChildren(heading, summary, actions);
      if (item.fieldLabel) {
        const fieldLabel = element('label', item.fieldLabel);
        const field = element('input');
        field.value = item.fieldValue;
        field.readOnly = true;
        fieldLabel.append(field);
        actions.append(fieldLabel);
      }
      if (item.feedback) actions.append(element('p', item.feedback, 'mockup-feedback'));
      if (item.primaryAction) {
        const button = element('button', item.primaryAction, 'primary');
        button.disabled = true;
        actions.append(button);
      }
      if (item.scenarioIds.length) summary.append(element('p', item.scenarioIds.join(' · '), 'mockup-scenario-refs'));
    }
    chooser.addEventListener('change', showState);
    showState();
    section.append(title, label, screen);
    if (Array.isArray(style.cues) && style.cues.length) {
      const cues = element('details');
      cues.append(element('summary', 'Style choices'));
      const list = element('ul');
      for (const cue of style.cues) list.append(element('li', cue));
      cues.append(list);
      section.append(cues);
    }
    if (draft.openQuestion) section.append(element('p', draft.openQuestion, 'mockup-feedback'));
    return section;
  }

  async function prepareStyleReference(file) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
      throw new Error('Choose a PNG, JPEG or WebP screenshot up to 20 MB.');
    }
    const image = await createImageBitmap(file).catch(() => {
      throw new Error('Athena could not read this image. Choose a different screenshot.');
    });
    try {
      const canvas = element('canvas');
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('This browser could not prepare the screenshot.');
      for (const maxSize of [1600, 1200, 900, 650, 450]) {
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        if (dataUrl.length <= 450000) return { name: file.name, dataUrl };
      }
      throw new Error('Athena could not fit this screenshot into the project. Choose a smaller image.');
    } finally {
      image.close();
    }
  }

  function renderCapabilityTasks() {
    const done = diagnosticState.rootApproved;
    const root = element('li');
    root.dataset.status = done ? 'done' : 'next';
    root.setAttribute('aria-label', done ? 'Root Definition, completed' : 'Root Definition, next task');
    const mark = element('span', done ? '✓' : '●', 'workflow-task-mark');
    mark.setAttribute('aria-hidden', 'true');
    root.append(mark, taskAction('Root Definition', () => {
      if (done) byId('root-canvas').scrollIntoView({ block: 'center' });
      else promptField.focus();
    }), element('span', done ? '' : 'Next', 'workflow-task-next'));

    const model = element('li');
    const link = taskAction('Capability Model', () => {
      (modelForm.hidden ? capabilityWorkspace : modelForm).scrollIntoView({ block: 'start' });
    });
    link.style.gridColumn = '2 / -1';
    model.append(link);
    byId('workflow-task-list').replaceChildren(root, model);
  }

  function triageComplete(state) {
    return canStartTriage(state) && state.triage?.workflowRevision === state.revision &&
      !!state.triage.confirmed && !firstUnansweredScenario(state.triage);
  }

  function firstUnansweredScenario(triage) {
    return triage.scenarios.find(item =>
      item.disposition === 'retained' && item.question && !item.answer?.trim());
  }

  function triagePendingMessage(state) {
    if (!state.triage) return 'Start Scenario Triage first.';
    if (state.triage.workflowRevision !== state.revision) return 'Refresh Scenario Triage for the confirmed workflow revision.';
    const pending = firstUnansweredScenario(state.triage);
    return pending ? 'Save the decision for ' + pending.id + ' · ' + pending.title + '.'
      : 'Click Verify the expanded workflow and business rules to confirm Scenario Triage.';
  }

  function currentExpansion(state) {
    if (!state.triage || !canStartTriage(state) || state.triage.workflowRevision !== state.revision ||
        state.expansion?.source !== JSON.stringify(state.triage)) return null;
    return state.expansion;
  }

  function showExpansion() {
    const section = byId('workflow-expansion');
    section?.scrollIntoView({ block: 'start' });
    section?.focus();
  }

  function decisionKey(value) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function remainingExpansionDecisions(workflow, decisionAnswers, scenarios) {
    const answered = new Set(decisionAnswers.map(item => decisionKey(item.question)));
    for (const item of scenarios) {
      if (item.disposition === 'retained' && item.question && item.answer?.trim()) {
        answered.add(decisionKey(item.question));
      }
    }
    return workflow.openDecisions.filter(question => !answered.has(decisionKey(question)));
  }

  function rebaseScenarioTriage(state) {
    const triage = state.triage;
    const currentSteps = state.diagram.steps.map(step => step.label);
    const previousSteps = triage.workflowSteps ?? [];
    const mapped = new Map();
    for (const [index, label] of previousSteps.entries()) {
      const matches = currentSteps.flatMap((item, next) => decisionKey(item) === decisionKey(label) ? [next + 1] : []);
      if (matches.length === 1) mapped.set(index + 1, matches[0]);
    }
    if (!triage.scenarios.every(item => item.steps.every(step => mapped.has(step)))) return null;
    return { ...triage, workflowRevision: state.revision, workflowSteps: currentSteps,
      scenarios: triage.scenarios.map(item => ({ ...item, steps: item.steps.map(step => mapped.get(step)) })) };
  }

  async function openExpansion(state, refresh = false, chatMessage = '') {
    if (requesting || problemState() !== state) return;
    if (!canStartTriage(state)) {
      banner.textContent = 'Confirm the Blue-Sky workflow and link a capability first.';
      return;
    }
    if (!state.triage) {
      banner.textContent = triagePendingMessage(state);
      return;
    }
    if (state.triage.workflowRevision !== state.revision) {
      const triage = rebaseScenarioTriage(state);
      if (triage) {
        const next = { ...state, triage };
        if (saveProblem(next)) await openExpansion(next, true);
      } else {
        await openTriage(state, true);
      }
      return;
    }

    const existing = currentExpansion(state);
    // The fallback generated rules, not a new diagram. A retry must not
    // silently mark the unchanged successful path as the verified expansion.
    if (existing?.workflowKept && !existing.verified && !existing.decisionsPending &&
        !existing.workflow.openDecisions.length) refresh = true;
    if (existing && !refresh && workflowIssue(existing.workflow)) {
      banner.textContent = 'The saved expansion needs correction. Review the scenario paths and regenerate it before verification.';
      return;
    }
    if (existing && !refresh && !existing.decisionsPending) {
      const pendingRelatedModels = existing.pendingRelatedModels ?? (existing.handoffEdited ? existingWorkflowModels(state) : []);
      const unanswered = firstUnansweredScenario(state.triage);
      if (!unanswered && !existing.workflow.openDecisions.length &&
          (!existing.verified || !state.triage.confirmed || existing.pendingRelatedModels === undefined)) {
        const triage = { ...state.triage, confirmed: true };
        const expansion = { ...existing, verified: true, pendingRelatedModels, source: JSON.stringify(triage) };
        if (saveProblem({ ...state, triage, expansion })) render();
      } else if (unanswered || existing.workflow.openDecisions.length) {
        expansionStatus = unanswered ? triagePendingMessage(state) : 'Resolve the open workflow decisions below the diagram first.';
        render();
      }
      const latest = problemState();
      const reviewed = currentExpansion(latest);
      if (reviewed?.verified && reviewed.pendingRelatedModels?.length) {
        await syncWorkflowModels(latest);
      }
      showExpansion();
      return;
    }
    const scenarios = state.triage.scenarios.filter(item => item.disposition === 'retained');
    if (!scenarios.length) {
      banner.textContent = 'Approve at least one scenario before expanding the workflow.';
      return;
    }
    if (!accessField.value) {
      banner.textContent = 'Open Project and enter your AI access code to draft the expanded workflow.';
      return;
    }
    expansionStatus = '';
    requesting = expandingWorkflow = true;
    byId('diagnostic-send').disabled = true;
    banner.textContent = '';
    render();
    try {
      const response = await fetch('/api/diagnostic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
        body: JSON.stringify({ phase: 'expanded-workflow', message: 'Draft the expanded workflow and business rules.',
          context: { diagram: state.diagram, revision: state.revision, confirmedRevision: state.confirmedRevision,includeRules:enabled(state,'rules'),
            brief: state.brief, evaluation: state.evaluation, scenarios,
            openDecisions: existing?.workflow.openDecisions ?? [],
            decisionAnswers: existing?.decisionAnswers ?? [] } })
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.workflow) {
        throw new Error(result?.error || 'Athena could not get an expanded workflow from the server. Try this task again.');
      }
      const pending = firstUnansweredScenario(state.triage);
      const triage = { ...state.triage, confirmed: !pending };
      const decisionAnswers = existing?.decisionAnswers ?? [];
      const openDecisions = remainingExpansionDecisions(result.workflow, decisionAnswers, triage.scenarios);
      const workflow = validateDiagram({ ...result.workflow, openDecisions }, 24, 72);
      const issue = workflowIssue(workflow);
      if (issue) throw new Error(issue);
      const diagramChanged = !existing ||
        JSON.stringify([existing.workflow.steps, existing.workflow.edges]) !== JSON.stringify([workflow.steps, workflow.edges]);
      const previousWorkflow = state.expansion?.workflow;
      const pendingRelatedModels = previousWorkflow && workflowModelSource(previousWorkflow) !== workflowModelSource(workflow)
        ? existingWorkflowModels(state) : state.expansion?.pendingRelatedModels;
      const expansion = { ...result, rules:enabled(state,'rules')?result.rules:state.expansion?.rules || [], workflow, decisionAnswers, source: JSON.stringify(triage),
        updatedAt: new Date().toISOString(), diagramChanged, pendingRelatedModels,
        verified: !result.workflowKept && !pending && !openDecisions.length };
      const blueSkyLayout = state.workflowLayouts?.blueSky;
      const workflowLayouts = result.workflowKept && blueSkyLayout?.key === workflowLayoutKey(workflow)
        ? { ...state.workflowLayouts, expanded: blueSkyLayout } : state.workflowLayouts;
      if (problemState() !== state) throw new Error('The workflow changed. Review your current decisions and try again.');
      const next = { ...state, triage, expansion, workflowLayouts };
      if (chatMessage) {
        const resultText = result.workflowKept ? 'I kept the original diagram because the proposed update failed validation. Your decisions are saved. Select Verify the expanded workflow to retry.'
          : expansion.verified ? 'I’ve generated the expanded workflow from your saved decisions. Review the branches and outcomes in the expanded diagram.'
          : 'I’ve drafted the expanded workflow. Resolve the outstanding decisions below the diagram before verification.';
        next.turns = [...(state.turns ?? []), {speaker:'You', message:chatMessage}, {speaker:'Athena', message:resultText}];
      }
      if (!saveProblem(next)) throw new Error('Athena could not save the updated diagram in this browser.');
      triageOpen = false;
      expansionStatus = pending ? triagePendingMessage({ ...state, triage })
        : result.workflowKept ? 'The proposed diagram failed validation. Verify again to retry using your saved decisions.'
        : expansion.verified ? '' : 'The diagram is updated. Review its open decisions before verification.';
    } catch (error) {
      expansionStatus = 'Diagram update failed. ' + error.message;
      banner.textContent = expansionStatus + ' Your saved scenario decisions are unchanged.';
      if (chatMessage && problemState() === state) promptField.value = chatMessage;
    } finally {
      requesting = expandingWorkflow = false;
      byId('diagnostic-send').disabled = false;
      render();
      const latest = problemState();
      const expansion = currentExpansion(latest);
      if (expansion?.verified && expansion.pendingRelatedModels?.length) await syncWorkflowModels(latest);
      if (expansion && !expansion.decisionsPending) showExpansion();
    }
  }

  function workflowModelSource(diagram) {
    return JSON.stringify([diagram.steps, diagram.edges.map(({ from, to, label, comment }) => [from, to, label, comment || ''])]);
  }

  function existingWorkflowModels(state) {
    return [...modelViews, 'mockup'].filter(view=>enabled(state,view)).filter(view => view === 'mockup' ? state.mockupDraft : state[view + 'Model']);
  }

  async function syncWorkflowModels(state) {
    const expansion = currentExpansion(state);
    if (requesting || !expansion?.verified || !expansion.pendingRelatedModels?.length) return;
    if (!accessField.value) {
      expansionStatus = 'Enter the AI access code under Project to update the related models.';
      render();
      return;
    }
    requesting = syncingWorkflowModels = true;
    byId('diagnostic-send').disabled = true;
    let view;
    try {
      for (view of expansion.pendingRelatedModels) {
        if(!enabled(state,view)) continue;
        const latest = problemState();
        const current = currentExpansion(latest);
        expansionStatus = 'Updating ' + (modelTitles[view] ?? 'Mockup') + ' from the confirmed workflow…';
        render();
        const message = 'Update the existing draft to reflect this confirmed workflow, preserving unaffected details and saved decisions.';
        let changes;
        if (view === 'mockup') {
          changes = { mockupDraft: await requestMockup(latest, current, message) };
        } else {
          const { model, answers } = await requestRelatedModel(latest, view, current, message);
          changes = { [view + 'Model']: model, [view + 'Answers']: answers };
        }
        const remaining = current.pendingRelatedModels.filter(item => item !== view);
        if (!saveProblem({ ...latest, ...changes, expansion: { ...current, pendingRelatedModels: remaining } })) {
          throw new Error('The revised model could not be saved.');
        }
      }
      expansionStatus = 'Related models updated and saved.';
    } catch (error) {
      expansionStatus = (modelTitles[view] ?? 'Mockup') + ' update failed. ' + error.message +
        ' Select Verify the expanded workflow and business rules to retry.';
    } finally {
      requesting = syncingWorkflowModels = false;
      byId('diagnostic-send').disabled = false;
      render();
    }
  }

  function expansionView(state, expansion) {
    const section = element('section');
    section.id = 'workflow-expansion';
    section.tabIndex = -1;
    section.append(element('h3', 'Expanded workflow · ' + (expansion.verified ? 'Verified' : 'Draft'), 'workflow-expansion-heading'));
    if (expansion.workflowKept && !expansion.verified) {
      section.append(element('p', 'The proposed diagram failed validation. Athena kept the confirmed diagram and your decisions. Use the verification button in Ask Athena to retry the diagram update.',
        'workflow-expansion-status'));
    } else if (expansion.updatedAt && !expansion.decisionsPending) {
      const status = element('p', expansion.diagramChanged
        ? 'Diagram and business rules updated and saved.'
        : 'Review saved. The diagram steps and connections stayed the same.', 'workflow-expansion-status');
      status.setAttribute('role', 'status');
      section.append(status);
    }
    if (syncingWorkflowModels) {
      const progress = element('p', expansionStatus, 'triage-progress workflow-sync-progress');
      progress.setAttribute('role', 'status');
      section.append(progress);
    }
    section.append(diagramView(expansion.workflow, 'Expanded activity diagram', state, expansion));
    const detail = element('div', '', 'workflow-notes');
    const groups = [
      ['Valid scenarios', state.triage.scenarios.filter(item => item.disposition === 'retained').map(item =>
        item.id + ' · ' + item.title + '. ' + item.condition + ' → ' + item.outcome + (item.answer ? ' Decision: ' + item.answer : ''))],
      ['Business rules', expansion.rules.map((item, index) =>
        'BR-' + String(index + 1).padStart(2, '0') + ' · ' + item.statement + ' (' + item.scenarioId + ' · ' + item.source + ')')]
    ];
    for (const [title, entries] of groups) {
      if(title==='Business rules' && !enabled(state,'rules')) continue;
      const group = element('details');
      group.append(element('summary', title));
      const list = element('ul');
      for (const entry of entries) list.append(element('li', entry));
      group.append(list);
      detail.append(group);
    }
    detail.append(acceptanceCriteriaReview(state, expansion));
    if (!expansion.decisionsPending && expansion.decisionAnswers?.length) {
      const applied = element('details');
      applied.append(element('summary', 'Applied decisions'));
      const list = element('ul');
      for (const item of expansion.decisionAnswers) list.append(element('li', item.question + ' — ' + item.answer));
      applied.append(list);
      detail.append(applied);
    }
    const decisions = expansionDecisions(state, expansion);
    if (decisions) detail.append(decisions);
    section.append(detail);
    return section;
  }

  function acceptanceReviewSource(expansion) {
    const source = [expansion.source, expansion.criteria];
    if (expansion.handoffEdited) source.push(expansion.workflow.steps, expansion.workflow.edges);
    return JSON.stringify(source);
  }

  function acceptanceCriteriaApproved(state, expansion) {
    return !!expansion?.criteria.length &&
      state.acceptanceReview?.source === acceptanceReviewSource(expansion) &&
      expansion.criteria.every(item => state.acceptanceReview.decisions.some(decision =>
        decision.scenarioId === item.scenarioId && decision.status === 'approved'));
  }

  function acceptanceCriteriaReview(state, expansion) {
    const group = element('details', '', 'acceptance-review');
    group.id = 'workflow-acceptance-criteria';
    group.append(element('summary', 'Acceptance criteria'));
    const feedback = element('p', '');
    feedback.setAttribute('role', 'status');
    group.append(feedback);

    const source = acceptanceReviewSource(expansion);
    const saved = state.acceptanceReview?.source === source ? state.acceptanceReview.decisions : [];
    const useCaseId = selectedProblem()?.id;
    for (const item of expansion.criteria) {
      const decision = saved.find(entry => entry.scenarioId === item.scenarioId);
      const card = element('fieldset', '', 'acceptance-criterion');
      card.append(element('legend', item.scenarioId));
      const steps = element('dl');
      for (const [label, text] of [['Given', item.given], ['When', item.when], ['Then', item.then]]) {
        steps.append(element('dt', label), element('dd', text));
      }
      const reason = field('Reason for rejection (optional)', decision?.reason ?? '', true, 1200);
      reason.wrapper.hidden = decision?.status !== 'rejected';
      reason.input.readOnly = requesting;

      function saveDecision(status, reasonText) {
        const latest = problemState();
        if (requesting || selectedProblem()?.id !== useCaseId || currentExpansion(latest) !== expansion) return false;
        const existing = latest.acceptanceReview?.source === source ? latest.acceptanceReview.decisions : [];
        const decisions = existing.filter(entry => entry.scenarioId !== item.scenarioId);
        decisions.push({ scenarioId: item.scenarioId, status, reason: reasonText });
        if (!saveProblem({ ...latest, acceptanceReview: { source, decisions } })) {
          feedback.textContent = 'Athena could not save this review decision. Try again.';
          return false;
        }
        const updated = problemState();
        renderMandatoryTasks(updated);
        feedback.textContent = acceptanceCriteriaApproved(updated, expansion)
          ? 'All acceptance criteria approved.' : 'Review decision saved.';
        return true;
      }

      const choices = element('div', '', 'acceptance-review-choices');
      const radios = [];
      for (const [status, label] of [['approved', 'Approve'], ['rejected', 'Reject']]) {
        const wrapper = element('label');
        const choice = element('input');
        choice.type = 'radio';
        choice.name = 'acceptance-' + item.scenarioId;
        choice.checked = decision?.status === status;
        choice.disabled = requesting;
        radios.push([choice, status]);
        choice.addEventListener('change', () => {
          if (!choice.checked) return;
          const previous = reason.wrapper.hidden ? 'approved' : 'rejected';
          if (!saveDecision(status, status === 'rejected' ? reason.input.value.trim() : '')) {
            const lastSaved = problemState().acceptanceReview;
            const lastStatus = lastSaved?.source === source
              ? lastSaved.decisions.find(entry => entry.scenarioId === item.scenarioId)?.status : undefined;
            for (const [radio, value] of radios) radio.checked = lastStatus === value;
            return;
          }
          reason.wrapper.hidden = status !== 'rejected';
          if (status === 'rejected' && previous !== 'rejected') reason.input.focus();
          if (status === 'approved') reason.input.value = '';
        });
        wrapper.append(choice, element('span', label));
        choices.append(wrapper);
      }
      reason.input.addEventListener('change', () => {
        if (!reason.wrapper.hidden) saveDecision('rejected', reason.input.value.trim());
      });
      card.append(steps, choices, reason.wrapper);
      group.append(card);
    }
    return group;
  }

  function expansionDecisions(state, expansion) {
    const questions = new Map();
    for (const item of state.triage.scenarios) {
      if (item.disposition !== 'retained' || !item.question) continue;
      const key = decisionKey(item.question);
      const entry = questions.get(key) ?? { question: item.question, scenarios: [] };
      entry.scenarios.push(item);
      questions.set(key, entry);
    }
    const openDecisions = expansion.decisionsPending ? expansion.workflow.openDecisions
      : remainingExpansionDecisions(expansion.workflow, expansion.decisionAnswers ?? [], state.triage.scenarios);
    for (const question of openDecisions) {
      const key = decisionKey(question);
      if (!questions.has(key)) questions.set(key, { question, scenarios: [] });
    }
    const saved = new Map((expansion.decisionAnswers ?? []).map(item => [decisionKey(item.question), item]));
    const awaiting = [...questions.entries()].filter(([key, entry]) =>
      !entry.scenarios.length || entry.scenarios.some(item => !item.answer?.trim()) ||
      openDecisions.some(question => decisionKey(question) === key) ||
      (expansion.decisionsPending && saved.has(key)));
    if (!awaiting.length && !expansion.decisionsPending) return null;
    const form = element('form', '', 'expansion-decisions');
    form.append(element('h3', 'Resolve decisions'));
    const inputs = awaiting.map(([key, entry]) => {
      const ids = entry.scenarios.map(item => item.id).join(', ');
      const previous = saved.get(key)?.answer ?? entry.scenarios.find(item => item.answer?.trim())?.answer ?? '';
      const { wrapper, input } = field((ids ? ids + ' · ' : '') + entry.question, previous, true, 1200);
      input.readOnly = requesting;
      form.append(wrapper);
      return { key, entry, input };
    });
    const submit = element('button', 'Save answers and update diagram', 'primary');
    submit.type = 'submit';
    submit.disabled = requesting;
    const message = element('p', expandingWorkflow ? 'Athena is updating the diagram and business rules…' : expansionStatus);
    message.setAttribute('role', 'status');
    form.append(submit, message);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (requesting || problemState() !== state) return;
      const answers = new Map();
      for (const { key, entry, input } of inputs) {
        const answer = input.value.trim();
        if (!answer) continue;
        saved.set(key, { question: entry.question, answer });
        for (const item of entry.scenarios) answers.set(item.id, answer);
      }
      if (!saved.size) {
        message.textContent = 'Enter an answer to update the diagram.';
        inputs[0]?.input.focus();
        return;
      }
      const triage = { ...state.triage, scenarios: state.triage.scenarios.map(item =>
        answers.has(item.id) ? { ...item, answer: answers.get(item.id) } : item) };
      const next = { ...state, triage, expansion: { ...expansion, source: JSON.stringify(triage),
        decisionAnswers: [...saved.values()], decisionsPending: true, verified: false } };
      if (saveProblem(next)) openExpansion(next, true);
      else message.textContent = 'Athena could not save your answers. Try again.';
    });
    return form;
  }

  function saveTriage(triage) {
    const state = problemState();
    if (!saveProblem({ ...state, triage })) return false;
    render();
    return true;
  }

  function showTriagePanel() {
    const panel = byId('workflow-triage');
    panel?.scrollIntoView({ block: 'start' });
    panel?.focus();
  }

  async function openTriage(state, refresh = false, message = '') {
    if (requesting || problemState() !== state) return;
    const existing = state.triage && !refresh;
    if (!existing && !canStartTriage(state)) return;
    if (!existing && !accessField.value) {
      banner.textContent = 'Open Project and enter your AI access code to start Scenario Triage.';
      return;
    }
    if (existing) {
      if (message) {
        const turns = [...(state.turns ?? []), { speaker:'You', message },
          { speaker:'Athena', message:'I’ve reopened your saved scenario list without changing your decisions. ' + discoveryGuide(state).reply }];
        if (!saveProblem({ ...state, turns })) return;
        promptField.value = '';
      }
      banner.textContent = '';
      triageOpen = true;
      render();
      showTriagePanel();
      return;
    }
    requesting = true;
    triageOpen = true;
    byId('diagnostic-send').disabled = true;
    if (message) promptField.readOnly = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    banner.textContent = 'Athena is drafting scenarios from the confirmed workflow…';
    render();
    try {
      const response = await fetch('/api/diagnostic', {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
        body: JSON.stringify({ phase: 'triage', message: 'Generate the candidate scenario backlog.',
          context: { diagram: state.diagram, brief: state.brief, evaluation: state.evaluation, revision: state.revision,
            confirmedRevision: state.confirmedRevision, capability: assignedCapability(state).name,
            useCase: useCaseName(selectedProblem()), turns: state.turns ?? [],
            ...(refresh ? { priorScenarios:state.triage?.scenarios ?? [] } : {}) } })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Athena could not start Scenario Triage.');
      const rows = result.scenarios;
      if (!Array.isArray(rows) || !rows.length || rows.length > 40 ||
          !rows.every(row => row?.title?.trim() && Array.isArray(row.steps) && row.steps.length &&
            row.steps.every(step => Number.isInteger(step) && step >= 1 && step <= state.diagram.steps.length) &&
            [row.pathType, row.condition, row.outcome, row.question].every(value => typeof value === 'string'))) {
        throw new Error('Athena returned an incomplete scenario backlog. Try Start Scenario Triage again.');
      }
      const previous = refresh ? state.triage?.scenarios ?? [] : [];
      const ids = new Set(previous.map(item => item.id));
      let sequence = 0;
      const titles = new Set();
      const scenarios = [];
      for (const row of rows) {
        const title = decisionKey(row.title);
        if (titles.has(title)) continue;
        titles.add(title);
        const same = previous.find(item => ['title', 'condition', 'outcome', 'question']
          .every(key => decisionKey(item[key] ?? '') === decisionKey(row[key])));
        if (same) {
          scenarios.push({ ...same, ...row });
        } else {
          let id;
          do { id = 'SC-' + String(++sequence).padStart(2, '0'); } while (ids.has(id));
          ids.add(id);
          scenarios.push({ ...row, id, disposition: 'retained', answer: '' });
        }
      }
      if (problemState() !== state) throw new Error('The workflow changed. Reopen the use case and retry Scenario Triage.');
      const triage = { workflowRevision: state.revision, confirmed: false, scenarios,
        workflowSteps: state.diagram.steps.map(step => step.label) };
      const turns = [...(state.turns ?? [])];
      if (message) turns.push({ speaker:'You', message });
      const count = scenarios.length;
      turns.push({ speaker:'Athena', message: 'I’ve drafted ' + count + (count === 1 ? ' scenario' : ' scenarios') +
        ' for ' + state.diagram.title + '. Review the list in Scenario Triage. Uncheck any paths you want to exclude. We’ll resolve open rules after you review the list.' });
      if (!saveProblem({ ...state, turns, triage })) {
        triageOpen = false;
      } else {
        if (message && promptField.value.trim() === message) promptField.value = '';
        banner.textContent = '';
      }
    } catch (error) {
      banner.textContent = controller.signal.aborted ? 'Scenario Triage timed out. Your saved work is unchanged. Please retry.'
        : error.message || 'Athena could not draft scenarios. Please try again.';
      triageOpen = false;
    } finally {
      clearTimeout(timeout);
      requesting = false;
      if (message) promptField.readOnly = false;
      byId('diagnostic-send').disabled = false;
      render();
      if (triageOpen) {
        showTriagePanel();
        if (refresh) banner.textContent = 'Scenario Triage was refreshed. Review the scenarios, then verify the expanded workflow.';
      }
    }
  }

  function renderTriage(state) {
    const panel = element('section');
    panel.id = 'workflow-triage';
    panel.tabIndex = -1;
    panel.append(element('h3', 'Scenario Triage'));
    let triage = state.triage;
    if (!triage) {
      panel.append(element('span', 'Athena is drafting scenarios…', 'triage-progress'));
      return panel;
    }
    const stale = triage.workflowRevision !== state.revision;
    if (stale && !requesting && canStartTriage(state)) {
      panel.append(taskAction('Refresh scenarios for this workflow', () => openExpansion(problemState())));
    }
    const describeBacklog = () => element('p', stale
      ? 'Review required. This backlog is based on workflow revision ' + triage.workflowRevision +
        '. The workflow is now at revision ' + state.revision + '. Prior decisions are retained.'
      : 'Workflow revision ' + triage.workflowRevision + ' · ' + (triage.confirmed ? 'Backlog confirmed' : 'Draft backlog · Uncheck any scenarios you want to exclude. Keeping a scenario does not commit it to delivery.'));
    const keptLabels = [];
    const description = describeBacklog();
    panel.append(description);
    const editors = new Map();
    const summary = element('div', '', 'triage-summary');
    const progress = element('strong');
    const hint = element('span');
    const advance = element('button', '', 'primary');
    advance.type = 'button';
    summary.append(progress, hint, advance);
    function focusDecision(id) {
      const input = editors.get(id).input;
      input.scrollIntoView({ block: 'center' });
      input.focus();
    }
    function unsavedDecision() {
      return triage.scenarios.find(item => editors.has(item.id) &&
        editors.get(item.id).input.value.trim() !== (item.answer ?? '').trim());
    }
    function showProgress() {
      const questions = triage.scenarios.filter(item => editors.has(item.id));
      const count = questions.filter(item => item.answer?.trim()).length;
      const pending = firstUnansweredScenario(triage);
      const dirty = unsavedDecision();
      const next = dirty || pending;
      const guide = discoveryGuide(problemState());
      progress.textContent = questions.length ? count + ' of ' + questions.length + ' decisions saved in this browser' : 'No decisions required';
      hint.textContent = dirty ? 'Save your changes to ' + dirty.id + ' before continuing.'
        : pending ? pending.title : guide.stage === 'verify' ? 'Review the scenarios you’ve kept, then verify the workflow.' : guide.reply;
      advance.hidden = !next && (!guide.run || guide.stage === 'review');
      advance.textContent = next ? 'Next: ' + next.id : guide.label ?? '';
      for (const [id, editor] of editors) {
        editor.link.hidden = !editor.saved || id === next?.id;
        editor.link.textContent = next ? 'Next: ' + next.id : 'See next step';
      }
    }
    advance.addEventListener('click', () => {
      const latest = problemState();
      if (requesting || latest.triage !== triage) return;
      const next = unsavedDecision() || firstUnansweredScenario(triage);
      if (next) return focusDecision(next.id);
      const guide = discoveryGuide(latest);
      if (guide.stage === 'verify' && !accessField.value && !currentExpansion(latest)) {
        hint.textContent = 'Open Project and enter your AI access code to draft the expanded workflow.';
        return;
      }
      return guide.run?.();
    });
    for (const scenario of triage.scenarios) {
      const card = element('section', '', 'triage-scenario');
      const approved = scenario.disposition !== 'excluded';
      const disposition = element('p', scenario.pathType + ' · ' + (approved ? (triage.confirmed ? 'Approved' : 'Proposed') : 'Excluded'));
      if (approved) keptLabels.push({ disposition, scenario });
      card.append(element('h4', scenario.id + ' · ' + scenario.title), disposition,
        element('p', scenario.condition), element('p', scenario.outcome));
      function update(changes, reopen = false) {
        if (requesting || stale || problemState().triage !== triage) return;
        saveTriage({ ...triage, confirmed: reopen ? false : triage.confirmed,
          scenarios: triage.scenarios.map(item => item.id === scenario.id ? { ...item, ...changes } : item) });
      }
      const label = element('label', '', 'triage-approval');
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.id = 'approve-scenario-' + scenario.id;
      checkbox.checked = approved;
      checkbox.disabled = stale || requesting;
      label.append(checkbox, element('span', 'Keep scenario'));
      card.append(label);
      const amendmentId = 'amend-scenario-' + scenario.id;
      checkbox.addEventListener('change', () => {
        update({ disposition: checkbox.checked ? 'retained' : 'excluded' }, true);
        (byId(checkbox.checked ? checkbox.id : amendmentId) ?? checkbox).focus();
      });
      if (!approved) {
        const amendment = field('Suggested amendment (optional)', scenario.amendment ?? '', true, 1200);
        amendment.input.id = amendmentId;
        amendment.input.readOnly = stale || requesting;
        amendment.input.addEventListener('change', () => {
          if (requesting || stale || problemState().triage !== triage) return;
          const next = { ...triage, scenarios: triage.scenarios.map(item => item.id === scenario.id
            ? { ...item, amendment: amendment.input.value.trim() } : item) };
          if (saveProblem({ ...problemState(), triage: next })) triage = next;
        });
        card.append(amendment.wrapper);
      } else {
        if (scenario.question) {
          card.append(element('p', scenario.question));
          if (scenario.answer || !stale) {
            const answer = field('Decision for ' + scenario.id, scenario.answer, true, 1200);
            answer.input.readOnly = stale || requesting;
            card.append(answer.wrapper);
            if (!stale) {
              const id = scenario.id;
              answer.input.id = 'triage-decision-' + id;
              const receipt = element('span', '', 'decision-receipt');
              receipt.setAttribute('role', 'status');
              const link = taskAction('', () => {
                if (requesting || problemState().triage !== triage) return;
                const pending = unsavedDecision() || firstUnansweredScenario(triage);
                if (pending) return focusDecision(pending.id);
                summary.scrollIntoView({ block: 'center' });
                if (!advance.hidden) advance.focus();
              });
              const editor = { input: answer.input, link, saved: false };
              editors.set(id, editor);
              function report(status, text) {
                editor.saved = status === 'saved';
                receipt.dataset.status = status;
                receipt.textContent = text;
              }
              function saveAnswer(explicit) {
                if (requesting || problemState().triage !== triage) return;
                const value = answer.input.value.trim();
                const current = triage.scenarios.find(item => item.id === id);
                const changed = value !== (current.answer ?? '').trim();
                if (changed) {
                  const next = { ...triage, confirmed: false, scenarios: triage.scenarios.map(item => item.id === id
                    ? { ...item, answer: value } : item) };
                  if (!saveProblem({ ...problemState(), triage: next })) {
                    report('error', id + ' not saved. Your text is still here. Try Save decision again.');
                    showProgress();
                    return;
                  }
                  const reopen = triage.confirmed;
                  triage = next;
                  if (reopen) {
                    description.textContent = describeBacklog().textContent;
                    for (const item of keptLabels) item.disposition.textContent = item.scenario.pathType + ' · Proposed';
                  }
                  renderTasks(problemState());
                  showDiscoveryAction(problemState());
                }
                if (value) report('saved', '✓ ' + id + (explicit
                  ? (changed ? ' saved in this browser.' : ' already saved in this browser.')
                  : ' saved automatically in this browser.'));
                else report('empty', changed ? 'Decision cleared. Enter a new answer or uncheck Keep scenario.' : 'Enter a decision for ' + id + '.');
                showProgress();
              }
              if (scenario.answer?.trim()) report('saved', '✓ ' + id + ' saved in this browser.');
              answer.input.addEventListener('input', () => {
                const current = triage.scenarios.find(item => item.id === id);
                if (answer.input.value.trim() !== (current.answer ?? '').trim()) report('dirty', 'Unsaved changes');
                else if (current.answer?.trim()) report('saved', '✓ ' + id + ' saved in this browser.');
                else report('empty', '');
                showProgress();
              });
              answer.input.addEventListener('change', () => saveAnswer(false));
              const actions = element('div', '', 'decision-actions');
              actions.append(taskAction('Save decision', () => saveAnswer(true)), receipt, link);
              card.append(actions);
            }
          }
        }
      }
      panel.append(card);
    }
    if (!stale && !requesting) {
      showProgress();
      panel.append(summary);
    }
    if (expandingWorkflow) {
      panel.append(element('span', 'Athena is updating the diagram and drafting business rules…', 'triage-progress'));
    }
    return panel;
  }

  function planWorkflowRoutes(edges, ranks) {
    const gaps = Array(Math.max(...ranks)).fill(0);
    let left = 0, right = 0;
    const tracks = edges.map(edge => {
      const first = ranks[edge.from - 1];
      const last = ranks[edge.to - 1] - 1;
      const exit = gaps[first]++;
      if (first === last) return { first, last, exit, entry: exit, gutter: null };
      const side = left <= right ? 'left' : 'right';
      const lane = side === 'left' ? left++ : right++;
      return { first, last, exit, entry: gaps[last]++, gutter: { side, lane } };
    });
    return { tracks, gaps, left, right };
  }

  function workflowRoutes(diagram, boxes, ranks, plan, width) {
    const rowTop = Array(Math.max(...ranks) + 1).fill(Infinity);
    const rowBottom = rowTop.map(() => -Infinity);
    boxes.forEach((box, index) => {
      const rank = ranks[index];
      rowTop[rank] = Math.min(rowTop[rank], box.top);
      rowBottom[rank] = Math.max(rowBottom[rank], box.bottom);
    });
    const used = plan.gaps.map(() => []);
    function trackX(box, gap, preferred, allowed) {
      const taken = used[gap];
      const low = box.left + Math.min(4, box.width / 4);
      const high = box.left + box.width - Math.min(4, box.width / 4);
      const available = x => x >= low && x <= high && taken.every(port => port === allowed || Math.abs(port - x) >= 4);
      let x = preferred;
      if (!available(x)) {
        for (let offset = 4; offset < box.width; offset += 4) {
          if (available(preferred + offset)) { x = preferred + offset; break; }
          if (available(preferred - offset)) { x = preferred - offset; break; }
        }
      }
      if (!available(x)) {
        while (taken.includes(x) && x !== allowed) x += 0.01;
      }
      taken.push(x);
      return x;
    }
    const ports = (edge, index, key) => {
      const match = diagram.edges.filter(item => item[key] === edge[key]);
      return (match.indexOf(diagram.edges[index]) + 1) / (match.length + 1);
    };
    const laneY = (rank, lane) => rowBottom[rank] +
      (rowTop[rank + 1] - rowBottom[rank]) * (lane + 1) / (plan.gaps[rank] + 1);

    return diagram.edges.map((edge, index) => {
      const { first, last, exit, entry, gutter } = plan.tracks[index];
      const from = boxes[edge.from - 1], to = boxes[edge.to - 1];
      const x1 = trackX(from, first, from.left + from.width * ports(edge, index, 'from'));
      const x2 = trackX(to, last, to.left + to.width * ports(edge, index, 'to'), gutter ? undefined : x1);
      const y1 = laneY(first, exit), y2 = laneY(last, entry);
      const x = gutter && (gutter.side === 'left' ? 12 + gutter.lane * 14 : width - 12 - gutter.lane * 14);
      const points = [[x1, from.bottom], [x1, y1]];
      if (gutter) points.push([x, y1], [x, y2]);
      points.push([x2, y2], [x2, to.top]);
      return { points, labelX: gutter ? (x + x1) / 2 : (x1 + x2) / 2, labelY: y1, x2, bottom: to.top };
    });
  }

  function workflowRoutePath(route, routes) {
    const commands = [];
    for (let index = 1; index < route.points.length; index++) {
      const [x1, y1] = route.points[index - 1], [x2, y2] = route.points[index];
      if (x1 === x2 && y1 === y2) continue;
      if (!routes || y1 !== y2) {
        commands.push('M ' + x1 + ' ' + y1 + ' L ' + x2 + ' ' + y2);
        continue;
      }
      const left = Math.min(x1, x2), right = Math.max(x1, x2);
      const crossings = routes.flatMap(other => other === route ? [] :
        other.points.slice(1).flatMap(([x, y], n) => {
          const [previousX, previousY] = other.points[n];
          return x === previousX && x - left > 5 && right - x > 5 &&
            y1 > Math.min(y, previousY) && y1 < Math.max(y, previousY) ? [x] : [];
        })).sort((a, b) => a - b);
      let cursor = left;
      for (const x of crossings) {
        if (x - 4 > cursor) commands.push('M ' + cursor + ' ' + y1 + ' H ' + (x - 4));
        cursor = Math.max(cursor, x + 4);
      }
      commands.push('M ' + cursor + ' ' + y1 + ' H ' + right);
    }
    return commands.join(' ');
  }

  function routeAroundActivities(start, end, obstacles, width, height) {
    const xs = [...new Set([8, width - 8, start[0], end[0], ...obstacles.flatMap(box => [box.left, box.right])])].sort((a, b) => a - b);
    const ys = [...new Set([8, height - 8, start[1], end[1], ...obstacles.flatMap(box => [box.top, box.bottom])])].sort((a, b) => a - b);
    const columns = xs.length;
    const indexOf = ([x, y]) => ys.indexOf(y) * columns + xs.indexOf(x);
    const startIndex = indexOf(start), endIndex = indexOf(end);
    const previous = new Int32Array(xs.length * ys.length).fill(-1);
    const queue = [startIndex];
    previous[startIndex] = startIndex;
    for (let cursor = 0; cursor < queue.length && previous[endIndex] === -1; cursor++) {
      const index = queue[cursor];
      const col = index % columns, row = Math.floor(index / columns);
      for (const [c, r] of [[col, row + 1], [col - 1, row], [col + 1, row], [col, row - 1]]) {
        if (c < 0 || c >= columns || r < 0 || r >= ys.length) continue;
        const next = r * columns + c;
        if (previous[next] !== -1) continue;
        const x = xs[col], y = ys[row], nextX = xs[c], nextY = ys[r];
        const blocked = obstacles.some(box => x === nextX
          ? x > box.left && x < box.right && Math.max(y, nextY) > box.top && Math.min(y, nextY) < box.bottom
          : y > box.top && y < box.bottom && Math.max(x, nextX) > box.left && Math.min(x, nextX) < box.right);
        if (blocked) continue;
        previous[next] = index;
        queue.push(next);
      }
    }
    if (previous[endIndex] === -1) return null;
    const path = [];
    for (let index = endIndex;; index = previous[index]) {
      path.push([xs[index % columns], ys[Math.floor(index / columns)]]);
      if (index === startIndex) break;
    }
    return path.reverse().filter(([x, y], index, all) => !index || index === all.length - 1 ||
      !((all[index - 1][0] === x && all[index + 1][0] === x) || (all[index - 1][1] === y && all[index + 1][1] === y)));
  }

  function workflowEndpoint(box, side, fraction) {
    if (side === 'left' || side === 'right') {
      const sign = side === 'left' ? -1 : 1;
      const point = [box.left + (sign === 1 ? box.width : 0), box.top + (box.bottom - box.top) * fraction];
      return { point, direction: [sign, 0] };
    }
    const sign = side === 'top' ? -1 : 1;
    return { point: [box.left + box.width * fraction, sign === 1 ? box.bottom : box.top], direction: [0, sign] };
  }

  function moveFromEndpoint(point, direction, distance) {
    return [point[0] + direction[0] * distance, point[1] + direction[1] * distance];
  }

  function manualWorkflowRoutes(routes, diagram, boxes, width, height, bends) {
    const obstacles = boxes.map(box => ({ left: box.left - 8, right: box.left + box.width + 8,
      top: box.top - 8, bottom: box.bottom + 8 }));
    return routes.map((route, index) => {
      const edge = diagram.edges[index];
      function endpoint(key, side, original, direction) {
        if (side !== 'left' && side !== 'right') return { point: original, direction };
        const peers = diagram.edges.filter(item => item[key] === edge[key] && item[key + 'Side'] === side);
        return workflowEndpoint(boxes[edge[key] - 1], side, (peers.indexOf(edge) + 1) / (peers.length + 1));
      }
      const first = endpoint('from', edge.fromSide, route.points[0], [0, 1]);
      const last = endpoint('to', edge.toSide, route.points.at(-1), [0, -1]);
      const start = moveFromEndpoint(first.point, first.direction, 9);
      const end = moveFromEndpoint(last.point, last.direction, 9);
      const bend = bends[index - 1];
      let middle;
      if (bend) {
        const toBend = routeAroundActivities(start, bend, obstacles, width, height);
        const fromBend = routeAroundActivities(bend, end, obstacles, width, height);
        if (toBend && fromBend) middle = [...toBend, ...fromBend.slice(1)];
      }
      middle ??= routeAroundActivities(start, end, obstacles, width, height);
      if (!middle) return route;
      const points = [first.point, ...middle, last.point];
      const [labelX, labelY] = bend ?? middle[Math.floor(middle.length / 2)];
      return { ...route, points, labelX, labelY, fromDirection: first.direction, toDirection: last.direction };
    });
  }

  function workflowLayoutKey(diagram) {
    return JSON.stringify([diagram.steps.map(step => [step.role, step.label]),
      diagram.edges.map(({ from, to }) => [from, to])]);
  }

  function diagramView(record, label, state, expansion) {
    const view = element('div');
    // Read old files without mutating them. Flag unsafe drafts before approval.
    const issue = workflowIssue(record);
    if (issue) {
      const warning = element('p', 'Review required: ' + issue +
        (expansion ? ' Correct the connections or regenerate the expansion.' :
          ' In Ask Athena, request a revised successful path. Check open questions before confirming.'), 'error');
      warning.setAttribute('role', 'alert');
      view.append(warning);
    }
    const tools = element('div', '', 'workflow-edit-tools');
    const layoutType = expansion ? 'expanded' : 'blueSky';
    const layoutKey = workflowLayoutKey(record);
    const savedLayout = state.workflowLayouts?.[layoutType];
    const matchingLayout = savedLayout?.key === layoutKey ? savedLayout : null;
    const positions = { ...matchingLayout?.positions };
    const bends = { ...matchingLayout?.bends };
    const labels = { ...matchingLayout?.labels };
    const comments = { ...matchingLayout?.comments };
    const toggle = taskAction(editingWorkflow ? 'Done editing' : 'Edit diagram', () => {
      editingWorkflow = !editingWorkflow;
      render();
      byId('toggle-workflow-edit')?.focus();
    });
    toggle.id = 'toggle-workflow-edit';
    toggle.setAttribute('aria-pressed', String(editingWorkflow));
    tools.append(toggle);
    const remove = taskAction('Delete connection', deleteSelectedConnection);
    remove.disabled = true;
    if (editingWorkflow) {
      tools.append(remove);
      if (matchingLayout) tools.append(taskAction('Reset layout', () => {
        const layouts = { ...state.workflowLayouts };
        delete layouts[layoutType];
        if (saveProblem({ ...state, workflowLayouts: layouts })) render();
      }));
    }
    const status = element('p', editingWorkflow
      ? 'Drag a grip to move an activity or bend a line. Click text to edit it, drag a + to add a line, or drag an arrow end to reconnect it.' : '');
    status.setAttribute('role', 'status');
    tools.append(status);
    view.append(tools);
    let selectedConnection;
    let selectedHandle;
    let drag;
    const menu = element('div', '', 'workflow-line-menu');
    menu.hidden = true;

    function selectConnection(connection, handle) {
      menu.hidden = true;
      selectedHandle?.setAttribute('aria-pressed', 'false');
      selectedConnection = connection;
      selectedHandle = handle;
      handle?.setAttribute('aria-pressed', 'true');
      remove.disabled = requesting || connection?.index === undefined;
      if (connection?.index !== undefined) {
        const edge = record.edges[connection.index];
        status.textContent = 'Selected: ' + record.steps[edge.from - 1].label + ' → ' + record.steps[edge.to - 1].label +
          '. Choose Delete connection or activate another activity to move it.';
      } else if (connection) {
        status.textContent = 'Choose the destination by activating its activity text.';
      }
    }

    function deleteSelectedConnection() {
      if (requesting || selectedConnection?.index === undefined) return;
      const edges = record.edges.filter((_, index) => index !== selectedConnection.index);
      let updated;
      try {
        updated = validateWorkflowConnections(record, edges, !!expansion);
      } catch {
        status.textContent = 'This is the only incoming connection for that activity. Add another incoming connection before deleting it.';
        const message = menu.querySelector('[role="status"]');
        if (message) message.textContent = status.textContent;
        return;
      }
      saveEdit(updated, 'Connection deleted.');
      byId('toggle-workflow-edit')?.focus();
    }
    function saveEdit(updated, message) {
      if (requesting || problemState() !== state) return;
      if (!saveWorkflowConnection(state, expansion, updated)) {
        status.textContent = 'Athena could not save the diagram change.';
        return;
      }
      render();
      banner.textContent = message;
    }
    function connect(connection, activity, side) {
      if (!activity) { status.textContent = 'Drop the connection onto an activity.'; return; }
      const edge = record.edges[connection.index];
      const movingSource = connection.end === 'source';
      const from = movingSource ? activity : edge?.from ?? connection.from;
      const to = movingSource ? edge.to : activity;
      const fromSide = movingSource ? side : edge?.fromSide ?? connection.fromSide;
      const toSide = movingSource ? edge.toSide : side;
      if (edge?.from === from && edge.to === to && edge.fromSide === fromSide && edge.toSide === toSide) {
        status.textContent = 'This connection is already attached there.';
        return;
      }
      if (record.edges.some((item, index) => index !== connection.index &&
          item.from === from && item.to === to)) {
        status.textContent = 'This connection already exists.';
        return;
      }
      let updated;
      try {
        const replacement = { ...edge, from, to, fromSide, toSide, label: edge?.label ?? '' };
        const edges = edge ? record.edges.map((item, index) => index === connection.index ? replacement : item)
          : [...record.edges, replacement];
        updated = validateWorkflowConnections(record, edges, !!expansion);
      } catch (error) {
        status.textContent = error.message;
        return;
      }
      if (edge?.from === from && edge.to === to) {
        if (saveProblem(expansion ? { ...state, expansion: { ...expansion, workflow: updated } }
          : { ...state, diagram: updated })) {
          render();
          banner.textContent = 'Connection point moved.';
        }
      } else {
        saveEdit(updated, 'Connection saved to “' + record.steps[to - 1].label + '”.');
      }
    }
    const diagram = withBoundaryNodes(record);
    const frame = element('div', '', 'canvas workflow-diagram');
    frame.setAttribute('aria-label', label);
    const links = svgElement('svg', { class: 'workflow-lines', 'aria-hidden': 'true' });
    const preview = svgElement('svg', { class: 'workflow-lines workflow-edit-preview', 'aria-hidden': 'true' });
    frame.append(links, preview);
    view.append(menu);
    function positionLineMenu(x, y) {
      const margin = 8;
      menu.hidden = false;
      const { width, height } = menu.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;
      const left = x + width + margin <= viewportWidth ? x + margin : x - width - margin;
      const top = y + height + margin <= viewportHeight ? y + margin : y - height - margin;
      menu.style.left = Math.max(margin, Math.min(left, viewportWidth - width - margin)) + 'px';
      menu.style.top = Math.max(margin, Math.min(top, viewportHeight - height - margin)) + 'px';
    }

    function openLineMenu(index, x, y, handle) {
      selectConnection({ index }, handle);
      const edge = record.edges[index];
      const removeLine = taskAction('Delete connection', deleteSelectedConnection);
      const comment = taskAction(edge.comment ? 'Edit comment' : 'Add comment', () => {
        const editor = element('form');
        const entry = field('Connection comment', edge.comment ?? '', true, 300);
        const save = element('button', 'Save comment', 'primary');
        save.type = 'submit';
        const cancel = taskAction('Cancel', () => openLineMenu(index, x, y, handle));
        editor.append(entry.wrapper, save, cancel);
        editor.addEventListener('submit', event => {
          event.preventDefault();
          const value = entry.input.value.trim();
          const edges = record.edges.map((item, edgeIndex) => edgeIndex === index ? { ...item, comment: value } : item);
          saveEdit({ ...record, edges }, 'Connection comment saved.');
        });
        menu.replaceChildren(editor);
        positionLineMenu(x, y);
        entry.input.focus({ preventScroll: true });
      });
      const close = taskAction('Close', () => { menu.hidden = true; handle?.focus(); });
      const message = element('p');
      message.setAttribute('role', 'status');
      menu.replaceChildren(removeLine, comment, close, message);
      positionLineMenu(x, y);
      removeLine.focus({ preventScroll: true });
    }
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        menu.hidden = true;
        selectedHandle?.focus();
      }
    });
    function connectionHandle(text, label, connection, className) {
      const handle = element('button', text, 'workflow-connection-handle ' + className);
      handle.type = 'button';
      handle.setAttribute('aria-label', label);
      handle.title = label;
      handle.setAttribute('aria-pressed', 'false');
      handle.disabled = requesting;
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || requesting) return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        const origin = handle.getBoundingClientRect();
        drag = { connection, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
          x: origin.left + origin.width / 2, y: origin.top + origin.height / 2 };
        selectConnection(null);
      });
      handle.addEventListener('pointermove', event => {
        if (!drag || drag.pointerId !== event.pointerId ||
            Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
        const bounds = frame.getBoundingClientRect();
        preview.replaceChildren(svgElement('path', { d: 'M ' + (drag.x - bounds.left) + ' ' +
          (drag.y - bounds.top) + ' L ' + (event.clientX - bounds.left) + ' ' + (event.clientY - bounds.top) }));
      });
      handle.addEventListener('pointerup', event => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        const active = drag;
        drag = null;
        preview.replaceChildren();
        if (Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < 5) {
          if (connection.index === undefined) {
            selectConnection(connection, handle);
            handle.focus({ preventScroll: true });
          } else {
            openLineMenu(connection.index, event.clientX, event.clientY, handle);
          }
          return;
        }
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-workflow-step]');
        const box = target?.getBoundingClientRect();
        const side = !box ? undefined : event.clientX <= box.left + 22 ? 'left'
          : event.clientX >= box.right - 22 ? 'right' : undefined;
        connect(active.connection, Number(target?.dataset.workflowStep), side);
      });
      handle.addEventListener('lostpointercapture', () => {
        drag = null;
        preview.replaceChildren();
      });
      handle.addEventListener('click', event => {
        if (event.detail !== 0 || requesting) return;
        if (connection.index === undefined) selectConnection(connection, handle);
        else {
          const bounds = handle.getBoundingClientRect();
          openLineMenu(connection.index, bounds.right, bounds.bottom, handle);
        }
      });
      handle.addEventListener('keydown', event => {
        if (event.key !== 'Delete' || connection.index === undefined || requesting) return;
        event.preventDefault();
        selectConnection(connection, handle);
        deleteSelectedConnection();
      });
      return handle;
    }
    let pendingDraw = 0;
    function requestDraw() {
      if (pendingDraw) return;
      pendingDraw = requestAnimationFrame(() => {
        pendingDraw = 0;
        if (frame.isConnected) draw();
      });
    }

    function persistLayout() {
      const latest = problemState();
      if (requesting || latest !== state) return;
      const layout = { key: layoutKey, width: frame.offsetWidth, positions, bends, labels, comments };
      const workflowLayouts = { ...latest.workflowLayouts, [layoutType]: layout };
      if (saveProblem({ ...latest, workflowLayouts })) {
        render();
        banner.textContent = 'Diagram layout saved.';
      } else {
        render();
      }
    }

    function layoutHandle(label, className, onDrag, onEnd) {
      const grip = element('button', '⠿', 'workflow-layout-grip ' + className);
      grip.type = 'button';
      grip.title = label;
      grip.setAttribute('aria-label', label);
      grip.disabled = requesting;
      let start;
      grip.addEventListener('pointerdown', event => {
        if (event.button !== 0 || requesting) return;
        event.preventDefault();
        grip.setPointerCapture(event.pointerId);
        start = [event.clientX, event.clientY];
      });
      grip.addEventListener('pointermove', event => {
        if (start) onDrag(event.clientX - start[0], event.clientY - start[1], event);
      });
      grip.addEventListener('pointerup', event => {
        if (!start) return;
        const moved = Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 3;
        if (moved) onDrag(event.clientX - start[0], event.clientY - start[1], event);
        start = null;
        onEnd(moved);
      });
      grip.addEventListener('lostpointercapture', () => {
        if (start) { start = null; onEnd(false); }
      });
      return grip;
    }

    const ranks = diagram.steps.map(() => 0);
    for (let index = 0; index < ranks.length; index++) {
      for (const edge of diagram.edges.filter(edge => edge.from === index + 1)) {
        ranks[edge.to - 1] = Math.max(ranks[edge.to - 1], ranks[index] + 1);
      }
    }
    const plan = planWorkflowRoutes(diagram.edges, ranks);
    const rows = Array.from({ length: Math.max(...ranks) + 1 }, (_, rank) => {
      const row = element('div', '', 'workflow-rank');
      if (plan.gaps[rank]) row.style.marginBottom = Math.max(52, plan.gaps[rank] * 28 + 24) + 'px';
      return row;
    });
    const leftPadding = 26 + plan.left * 14;
    const rightPadding = 26 + plan.right * 14;
    frame.style.paddingLeft = leftPadding + 'px';
    frame.style.paddingRight = rightPadding + 'px';
    const widestRow = Math.max(...rows.map((_, rank) => ranks.filter(value => value === rank).length));
    frame.style.minWidth = Math.max(matchingLayout?.width ?? 0,
      leftPadding + rightPadding + widestRow * 130 + (widestRow - 1) * 18) + 'px';
    function moveNode(node, key, label, className) {
      const original = positions[key];
      const place = offset => {
        node.style.transform = offset ? 'translate(' + offset[0] + 'px, ' + offset[1] + 'px)' : '';
      };
      place(original);
      if (!editingWorkflow) return null;
    let validPosition = false;
    return layoutHandle(label, className, (dx, dy) => {
      const offset = [(original?.[0] ?? 0) + dx, (original?.[1] ?? 0) + dy];
      place(offset);
      const bounds = frame.getBoundingClientRect(), box = node.getBoundingClientRect();
      validPosition = box.left >= bounds.left + 12 && box.right <= bounds.right - 12 &&
        box.top >= bounds.top + 18 && box.bottom <= bounds.bottom - 18 &&
        [...frame.querySelectorAll('.workflow-step, .workflow-boundary')].every(other => {
          if (other === node) return true;
          const rect = other.getBoundingClientRect();
          return box.right + 20 <= rect.left || box.left >= rect.right + 20 ||
            box.bottom + 20 <= rect.top || box.top >= rect.bottom + 20;
        });
      if (validPosition) positions[key] = offset;
      else {
        place(original);
        if (original) positions[key] = original;
        else delete positions[key];
      }
      requestDraw();
    }, moved => {
      if (moved && validPosition) persistLayout();
      else {
        place(original);
        if (original) positions[key] = original;
        else delete positions[key];
        if (moved) status.textContent = 'Keep nodes inside the canvas and leave space between them.';
        requestDraw();
      }
    });
    }

    const nodes = diagram.steps.map((step, index) => {
      const boundary = step.kind === 'start' || step.kind === 'end';
      const node = element('div', boundary && step.kind === 'end' ? '×' : '', boundary
        ? 'workflow-boundary workflow-' + step.kind : 'workflow-step workflow-' + step.kind);
      const identifier = step.kind === 'start' ? 'start' : step.layoutKey ?? index;
      const grip = moveNode(node, identifier, boundary ? 'Move ' + step.label + ' node' : 'Move activity ' + step.label,
        boundary ? 'workflow-boundary-grip' : 'workflow-activity-grip');
      if (boundary) {
        node.setAttribute('role', grip ? 'group' : 'img');
        node.setAttribute('aria-label', step.label);
        node.title = step.label;
        if (grip) {
          grip.textContent = '';
          node.append(grip);
        }
        rows[ranks[index]].append(node);
        return node;
      }
      if (step.role) node.append(element('small', step.role));
      if (editingWorkflow) {
        node.dataset.workflowStep = String(index);
        const text = element('button', step.label, 'workflow-edit-label');
        text.type = 'button';
        text.disabled = requesting;
        text.title = 'Edit activity wording';
        text.addEventListener('click', () => {
          if (selectedConnection) {
            const connection = selectedConnection;
            selectConnection(null);
            connect(connection, index);
            return;
          }
          const input = element('textarea');
          input.value = step.label;
          input.rows = 2;
          input.maxLength = 300;
          input.setAttribute('aria-label', 'Edit activity wording');
          text.replaceWith(input);
          input.focus();
          input.select();
          input.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              input.replaceWith(text);
              text.focus();
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              input.blur();
            }
          });
          input.addEventListener('blur', () => {
            if (!input.isConnected) return;
            const wording = input.value.trim();
            if (!wording || wording === step.label) { input.replaceWith(text); return; }
            const steps = record.steps.map((item, itemIndex) => itemIndex === index - 1 ? { ...item, label: wording } : item);
            saveEdit({ ...record, steps }, 'Activity wording saved.');
          });
        });
        node.append(grip, text, connectionHandle('+', 'Add connection from ' + step.label, { from: index }, 'workflow-add-handle'));
        for (const side of ['left', 'right']) {
          node.append(connectionHandle('+', 'Add connection from the ' + side + ' of ' + step.label,
            { from: index, fromSide: side }, 'workflow-side-handle workflow-side-' + side));
        }
      } else {
        node.append(element('strong', step.label));
      }
      rows[ranks[index]].append(node);
      return node;
    });
    frame.append(...rows);
    const endHandles = editingWorkflow ? record.edges.map((edge, index) => {
      const handle = connectionHandle('●', 'Move connection from ' + record.steps[edge.from - 1].label + ' to ' +
        record.steps[edge.to - 1].label, { index }, 'workflow-move-handle');
      frame.append(handle);
      return handle;
    }) : [];
    const sourceHandles = editingWorkflow ? record.edges.map((edge, index) => {
      const handle = connectionHandle('○', 'Move source of connection from ' + record.steps[edge.from - 1].label + ' to ' +
        record.steps[edge.to - 1].label, { index, end: 'source' }, 'workflow-move-handle workflow-source-handle');
      frame.append(handle);
      return handle;
    }) : [];
    const bendHandles = editingWorkflow ? record.edges.map((edge, index) => {
      const original = bends[index];
      let validBend = false;
      const grip = layoutHandle('Bend connection from ' + record.steps[edge.from - 1].label + ' to ' +
        record.steps[edge.to - 1].label, 'workflow-bend-grip', (_dx, _dy, event) => {
        const bounds = frame.getBoundingClientRect();
        const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
        validBend = x >= 8 && x <= bounds.width - 8 && y >= 8 && y <= bounds.height - 8 &&
          [...frame.querySelectorAll('.workflow-step, .workflow-boundary')].every(node => {
            const box = node.getBoundingClientRect();
            return event.clientX <= box.left - 8 || event.clientX >= box.right + 8 ||
              event.clientY <= box.top - 8 || event.clientY >= box.bottom + 8;
          });
        if (validBend) bends[index] = [x, y];
        else if (original) bends[index] = original;
        else delete bends[index];
        requestDraw();
      }, moved => {
        if (moved && validBend) persistLayout();
        else {
          if (original) bends[index] = original;
          else delete bends[index];
          if (moved) status.textContent = 'Drop the bend in open space between activities.';
          requestDraw();
        }
      });
      frame.append(grip);
      return grip;
    }) : [];

    function annotationHandles(kind, offsets) {
      return editingWorkflow ? record.edges.map((edge, index) => {
        if (!edge[kind]) return null;
        const original = offsets[index];
        const grip = layoutHandle('Move line ' + kind + ': ' + edge[kind], 'workflow-annotation-grip', (dx, dy) => {
          offsets[index] = [(original?.[0] ?? 0) + dx, (original?.[1] ?? 0) + dy];
          requestDraw();
        }, moved => {
          if (moved) persistLayout();
          else {
            if (original) offsets[index] = original;
            else delete offsets[index];
            requestDraw();
          }
        });
        grip.textContent = edge[kind];
        frame.append(grip);
        return grip;
      }) : [];
    }

    const labelHandles = annotationHandles('label', labels);
    const commentHandles = annotationHandles('comment', comments);

    function drawAnnotation(text, x, y, grip, offset = [0, 0]) {
      if (!text) return;
      const left = Math.max(5, Math.min(frame.clientWidth - 5, x + offset[0]));
      const top = Math.max(12, Math.min(frame.clientHeight - 6, y + offset[1]));
      if (grip) {
        grip.style.left = left + 'px';
        grip.style.top = top + 'px';
      } else {
        const annotation = svgElement('text', { x: left, y: top, 'text-anchor': 'middle' });
        annotation.textContent = text;
        links.append(annotation);
      }
    }

    function draw() {
      const bounds = frame.getBoundingClientRect();
      const boxes = nodes.map(node => {
        const box = node.getBoundingClientRect();
        return { left: box.left - bounds.left, top: box.top - bounds.top, bottom: box.bottom - bounds.top, width: box.width };
      });
      const automatic = workflowRoutes(diagram, boxes, ranks, plan, bounds.width);
      const routes = Object.keys(positions).length || Object.keys(bends).length || record.edges.some(edge => edge.fromSide || edge.toSide)
        ? manualWorkflowRoutes(automatic, diagram, boxes, bounds.width, bounds.height, bends) : automatic;
      links.replaceChildren();
      for (const [index, edge] of diagram.edges.entries()) {
        const route = routes[index];
        const { labelX, labelY } = route;
        const endpoint = route.points.at(-1);
        const direction = route.toDirection ?? [0, -1];
        const [x2, y2] = endpoint;
        const [baseX, baseY] = moveFromEndpoint(endpoint, direction, 6);
        const perpendicular = [-direction[1] * 4, direction[0] * 4];
        const edgeIndex = index - 1;
        const handle = endHandles[edgeIndex];
        const bendHandle = bendHandles[edgeIndex];
        if (bendHandle) {
          let longest = 0;
          let point = bends[edgeIndex];
          if (!point) {
            for (let n = 1; n < route.points.length; n++) {
              const [x1, y1] = route.points[n - 1], [x2, y2] = route.points[n];
              const length = Math.abs(x2 - x1) + Math.abs(y2 - y1);
              if (length > longest) { longest = length; point = [(x1 + x2) / 2, (y1 + y2) / 2]; }
            }
          }
          if (point) {
            bendHandle.style.left = point[0] + 'px';
            bendHandle.style.top = point[1] + 'px';
          }
        }
        if (handle) {
          const [x, y] = moveFromEndpoint(endpoint, direction, 12);
          handle.style.left = x + 'px';
          handle.style.top = y + 'px';
        }
        const sourceHandle = sourceHandles[edgeIndex];
        if (sourceHandle) {
          const [x, y] = moveFromEndpoint(route.points[0], route.fromDirection ?? [0, 1], 16);
          sourceHandle.style.left = x + (route.fromDirection?.[0] ? 0 : 13) + 'px';
          sourceHandle.style.top = y + 'px';
        }
        links.append(svgElement('path', { d: workflowRoutePath(route, routes) +
          ' M ' + (baseX - perpendicular[0]) + ' ' + (baseY - perpendicular[1]) + ' L ' + x2 + ' ' + y2 +
          ' L ' + (baseX + perpendicular[0]) + ' ' + (baseY + perpendicular[1]) }));
        if (handle && !requesting) {
          const hit = svgElement('path', { d: workflowRoutePath(route), class: 'workflow-line-hit' });
          hit.addEventListener('click', event => {
            event.stopPropagation();
            openLineMenu(edgeIndex, event.clientX, event.clientY, handle);
          });
          links.append(hit);
        }
        drawAnnotation(edge.label, labelX, labelY - 6, labelHandles[edgeIndex], labels[edgeIndex]);
        drawAnnotation(edge.comment, labelX, labelY + 13, commentHandles[edgeIndex], comments[edgeIndex]);
      }
      renderOverview();
    }
    resize = new ResizeObserver(draw);
    resize.observe(frame);
    const viewport = element('div', '', 'workflow-diagram-viewport');
    viewport.append(frame);
    view.append(viewport);
    return view;
  }

  const decisionDrafts = new WeakMap();
  function decisionEditor(state) {
    const panel = element('section', '', 'workflow-decisions');
    const status = element('div');
    status.setAttribute('role', 'status');
    const update = element('button', 'Update workflow', 'primary');
    update.type = 'button';
    const drafts = decisionDrafts.get(state) ?? [];
    decisionDrafts.set(state, drafts);
    panel.append(element('h3', 'Open decisions'), element('div', 'Answer any questions you’re ready to resolve. Leave the others blank.'));
    const fields = state.diagram.openDecisions.map((question, index) => {
      const label = element('label', question);
      const field = element('textarea');
      field.id = 'workflow-answer-' + (index + 1);
      field.rows = 2;
      field.placeholder = 'Your answer…';
      field.value = drafts[index] ?? '';
      field.disabled = requesting;
      field.oninput = () => {
        drafts[index] = field.value;
        update.disabled = requesting || !drafts.some(value => value?.trim());
        status.textContent = '';
      };
      label.append(field);
      panel.append(label);
      return field;
    });
    update.disabled = requesting || !drafts.some(value => value?.trim());
    update.onclick = async () => {
      if (requesting || state !== problemState()) return;
      const answers = fields.flatMap((field, i) => field.value.trim()
        ? ['Decision ' + (i + 1) + ': ' + state.diagram.openDecisions[i] + '\nAnswer: ' + field.value.trim()] : []);
      if (!answers.length) return;
      const message = 'Apply these answers to the workflow. Keep all unanswered decisions open.\n' + answers.join('\n\n');
      if (message.length > 4000) {
        status.textContent = 'Please shorten the answers or submit fewer at once. The questions and answers together exceed 4,000 characters.';
        return;
      }
      if (!accessField.value) {
        status.textContent = 'Open Project and enter your AI access code before updating.';
        return;
      }
      update.disabled = true;
      fields.forEach(field => field.disabled = true);
      status.textContent = 'Updating workflow…';
      await send(message);
    };
    panel.append(update, status);
    return panel;
  }

  function notes(title, items) {
    const section = element('section');
    section.append(element('h3', title));
    const list = element('ul');
    for (const item of items) list.append(element('li', item));
    section.append(list);
    return section;
  }

  function evaluationView(state, editable = false) {
    const section = element('section', '', 'workflow-evaluation');
    section.setAttribute('aria-label', 'Problem situation evaluation');
    const fields = [
      ['inaction', 'If we do nothing then…'],
      ['value', 'The value of this change is that…']
    ];
    if (state.evaluation && !editable) {
      const statements = element('dl');
      for (const [key, label] of fields) {
        statements.append(element('dt', label), element('dd', state.evaluation[key]));
      }
      section.append(statements);
    }
    if (!editable) {
      section.hidden = !state.evaluation;
      return section;
    }
    const editor = element('details');
    editor.append(element('summary', state.evaluation ? 'Edit impact and value' : 'Add impact and value'));
    const form = element('form');
    const inputs = fields.map(([key, label]) => {
      const entry = field(label, state.evaluation?.[key] ?? '', true, 2000);
      entry.input.required = true;
      form.append(entry.wrapper);
      return [key, entry.input];
    });
    const submit = element('button', 'Save impact and value', 'primary');
    submit.type = 'submit';
    submit.disabled = requesting;
    form.append(submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (requesting || problemState() !== state) return;
      const evaluation = Object.fromEntries(inputs.map(([key, input]) => [key, input.value.trim()]));
      const missing = inputs.find(([key]) => !evaluation[key]);
      if (missing) { missing[1].focus(); return; }
      if (saveProblem({ ...state, evaluation })) render();
    });
    editor.append(form);
    section.append(editor);
    return section;
  }

  function specialistView(item) {
    const state = item.state;
    const parent = assignedCapability(state);
    pendingArea.replaceChildren(element('h2', useCaseName(item)), element('p', item.type + ' · ' +
      (parent ? 'Linked capability · ' + parent.name : 'No linked capability')));
    intake.hidden = false;
    const tasks = byId('workflow-task-list');
    byId('workflow-tasks').hidden = false;
    function progress(labels, current) {
      tasks.replaceChildren();
      labels.forEach((label, index) => {
        const row = element('li');
        row.dataset.status = index < current ? 'done' : index === current ? 'next' : 'pending';
        row.append(element('span', index < current ? '✓' : '●', 'workflow-task-mark'), element('span', label));
        if (index === current) row.append(element('small', 'Now'));
        tasks.append(row);
      });
    }
    if (item.type === 'Reporting') {
      intake.textContent = 'What questions should this report answer? Choose the relevant categories, then keep the questions that matter.';
      window.renderReportingCase(pendingArea, state.reporting, {
        name: useCaseName(item), id:item.id, capability:parent?.name || '',
        prompt: screen=>showPrompt('report:'+screen,false,screen==='mockup'?'Show this as a pie chart…':'Ask about this reporting step…'),
        pendingStories: item.state.manualStories ?? [],
        save: reporting => {
          if (selectedProblem()?.id !== item.id) return false;
          const next = {...problemState(),reporting};
          if (reporting.requirements) delete next.manualStories;
          const saved = saveProblem(next);
          if (saved) renderItems(true);
          return saved;
        },
        tasks: (step,open,finalised,deferred,models) => {
          const labels = ['Establish reporting context','Select categories','Triage business questions','Define data and availability','Choose formats and devices','Review catalogue','Generate reporting User Stories','Resolve business rules','Approve reporting requirements'];
          intake.textContent = step === 0 ? 'Who will use this report and what decisions will it support?' :
            step >= 6 ? 'Check each actor, reporting need and benefit against the original questions. Confirm any assumptions before approval.' :
            'Review the business questions, data and presentation choices for this report.';
          if (open) {
            labels[7] = 'Business rules · '+open+' open';
            labels[8] = 'Finalise User Stories';
          }
          if (deferred) labels[7]='Business rules · '+deferred+' deferred';
          if (step===labels.length && !finalised) intake.textContent='Reporting requirements approved for this revision.';
          if (finalised) {
            labels[8]='User Stories finalised';
            intake.textContent='Your User Stories are saved. You can review deferred questions in the summary.';
          }
          if (promptView?.screen==='report:mockup') intake.textContent = 'Ask for a bar chart, line chart, pie chart or table. Include a story ID to change just one panel.';
          progress(labels, step);
          for (const [label,done] of models) {
            const row = element('li');
            row.dataset.status = done ? 'done' : 'pending';
            row.append(element('span',done?'✓':'●','workflow-task-mark'),element('span',label));
            tasks.append(row);
          }

        },
        done: () => { showUseCaseDiagram = true; useCaseCapabilityId = parent?.id ?? null; render(); }
      });
      return;
    }
    intake.textContent = 'Which quality or constraint matters, under what conditions, and how will you verify it?';
    const fields = ['Quality or constraint','Operating conditions and scope','Measurable target and units','How will it be verified?'];
    const notes = element('div');
    notes.id = 'special-notes';
    const answers = [...(state.qualityNotes || [])];
    const update = () => {
      const gap = fields.findIndex((_, i) => !answers[i]?.trim());
      progress(fields, gap < 0 ? fields.length : gap);
    };
    fields.forEach((field, i) => {
      const label = element('label', field);
      const box = element('textarea');
      box.rows = 2;
      box.value = answers[i] || '';
      box.oninput = () => {
        answers[i] = box.value;
        if (saveProblem({ ...problemState(), qualityNotes: [...answers] })) update();
      };
      label.append(box);
      notes.append(label);
    });
    pendingArea.append(notes);
    update();
  }

  byId('case-delete').onclick = () => {
    const item = selectedProblem();
    if (!item || requesting || showUseCaseDiagram || activeArea !== 'problem') return;
    const parent = assignedCapability(item.state);
    if (!confirm('Delete “' + useCaseName(item) + '” and its saved work from ' + activeProject().name + '? This cannot be undone.')) return;
    const remaining = problemItems().filter(other => other.id !== item.id).map(other =>
      other.uml ? {...other,uml:{...other.uml,links:other.uml.links.filter(l=>l.id!==item.id)}} : other);
    if (!saveItems(remaining, remaining[0]?.id ?? null)) return;
    promptField.value = '';
    useCaseCapabilityId = parent?.id ?? null;
    showUseCaseDiagram = true;
    relatedView = 'workflow';
    banner.textContent = '';
    renderDiagnostic();
  };

  function render() {
    const state = problemState();
    const isUseCaseDiagram = activeArea === 'problem' && showUseCaseDiagram;
    const hasDetail = activeArea === 'problem' && !isUseCaseDiagram;
    if(hasDetail && !enabled(state,relatedView)) relatedView='stories';
    const extra=hasDetail && ['stories','criteria','rules','nfr'].includes(relatedView);
    const isMockups = hasDetail && relatedView === 'mockup';
    const isRelatedModel = hasDetail && modelViews.includes(relatedView);
    const specialist = hasDetail && ['Reporting', 'Non-functional'].includes(selectedProblem()?.type);
    const isProblem = hasDetail && !specialist && relatedView === 'workflow';
    const isCapability = activeArea === 'capability';
    byId('discovery-action').replaceChildren();
    const workflowControls = byId('workflow-edit-controls');
    workflowControls.replaceChildren(...(isProblem ? [evaluationView(state, true)] : []));
    const isPending = !!activeArea && !isProblem && !isCapability;
    updateNavigation();
    renderItems(activeArea === 'problem');
    workspace.hidden = !isProblem;
    intake.hidden = !isProblem || !!state.brief;
    byId('workflow-tasks').hidden = !isProblem && !isCapability && !isMockups && !isRelatedModel;
    byId('mandatory-tasks').hidden = !hasDetail || specialist;
    byId('task-toggle').hidden = !hasDetail && !isCapability;
    if (hasDetail && !specialist) renderMandatoryTasks(state);
    if (isProblem) renderTasks(state);
    if (isCapability) renderCapabilityTasks();
    capabilityWorkspace.hidden = !isCapability;
    if (!specialist || selectedProblem()?.type!=='Reporting') {
      const screen=activeArea==='dashboard'?'story dashboard':isCapability?'capability':isUseCaseDiagram?'diagram':specialist?'non-functional':relatedView;
      showPrompt(screen,isProblem || isCapability);
    }
    pendingArea.hidden = !isPending;
    resize?.disconnect();
    if (isCapability) {
      promptField.placeholder = 'Describe the business you want to model.';
      return false;
    }
    diagnosticSummary.hidden = true;
    rootForm.hidden = true;
    modelForm.hidden = true;
    byId('overview-viewport').replaceChildren();
    byId('overview-viewport').style.height = '';
    if (!isProblem) {
      pendingArea.replaceChildren();
      if (activeArea==='dashboard') dashboard();
      else if (isUseCaseDiagram) renderUseCaseDiagram();
      else if (specialist) specialistView(selectedProblem());
      else if(extra) renderStoryArea(state);
      else if (isMockups) renderMockups(state);
      else if (isRelatedModel) renderRelatedModel(state, relatedView);
      else if (hasDetail && relatedView === 'impact') renderImpactAssessment(state);
      else if (isPending) {
        const label = areaButtons.find(button => button.dataset.area === activeArea)?.textContent;
        pendingArea.append(element('h2', label), element('p', 'This area is not available yet.'));
      }
      if(hasDetail && !specialist && (extra || relatedView==='impact')) selectedTasks(state);
      return true;
    }
    intake.textContent = question;
    promptField.placeholder = 'Describe the workflow or suggest a correction…';
    diagnosticSummary.hidden = true;
    rootForm.hidden = true;
    modelForm.hidden = true;
    workspace.replaceChildren();
    const header = element('div', '', 'workflow-top');
    const item = selectedProblem();
    const heading = element('h2', useCaseName(item));
    heading.id = 'workflow-title';
    heading.tabIndex = -1;
    header.append(heading);
    const subtitle = item?.useCaseName || useCaseName(item) !== item?.name ? item?.name : state.diagram?.title;
    if (subtitle && subtitle !== useCaseName(item)) header.append(element('h3', subtitle, 'use-case-subtitle'));
    const capabilityName = assignedCapability(state)?.name.trim();
    if (capabilityName) {
      header.append(element('p', 'Linked capability · ' + capabilityName));
    }
    header.append(evaluationView(state), relatedModelLinks());
    if (state.diagram) {
      const confirmed = state.confirmedRevision === state.revision && !workflowIssue(state.diagram);
      header.append(element('p', (confirmed ? 'Confirmed' : 'Draft') + ' · Revision ' + state.revision));
    }
    workspace.append(header);
    if (state.diagram) {
      const expansion = currentExpansion(state);
      if (expansion) workspace.append(expansionView(state, expansion));
      else workspace.append(diagramView(state.diagram, 'Blue-Sky activity diagram', state));
      const detail = element('div', '', 'workflow-notes');
      if (state.diagram.exclusions.length) detail.append(notes('Out of scope', state.diagram.exclusions));
      if (state.diagram.openDecisions.length) detail.append(decisionEditor(state));
      workspace.append(detail);
      if (state.confirmedRevision !== state.revision) {
        const actions = element('div', '', 'workflow-actions');
        const start = pendingTriageStart(state);
        const confirm = element('button', start ? 'Confirm workflow and start Scenario Triage' : 'Confirm workflow', 'primary');
        confirm.type = 'button';
        confirm.id = 'confirm-workflow';
        confirm.disabled = requesting || !!workflowIssue(state.diagram);
        confirm.addEventListener('click', () => confirmRevision(state, start));
        actions.append(confirm);
        workflowControls.append(actions);
      }
    } else {
      byId('overview-viewport').replaceChildren();
      byId('overview-viewport').style.height = '';
    }

    if (triageOpen) workspace.append(renderTriage(state));
    return true;
  }

  function changeConnection(diagram, edgeIndex, target, expanded) {
    if (diagram.edges.some((edge, index) => index !== edgeIndex && edge.from === diagram.edges[edgeIndex].from && edge.to === target)) {
      throw new Error('This connection already exists.');
    }
    const edges = diagram.edges.map((edge, index) => index === edgeIndex ? { ...edge, to: target } : edge);
    return validateWorkflowConnections(diagram, edges, expanded);
  }

  function validateWorkflowConnections(diagram, edges, expanded) {
    const updated = orderConnections(diagram, edges, expanded);
    const issue = workflowIssue(updated);
    if (issue) throw new Error(issue);
    return updated;
  }

  function orderConnections(diagram, edges, expanded) {
    if (edges.some(edge => edge.to <= edge.from)) {
      const numbers = diagram.steps.map((_, index) => index + 1);
      const inbound = numbers.map(number => edges.filter(edge => edge.to === number).length);
      const order = numbers.filter(number => !inbound[number - 1]);
      if (order.length !== 1 || order[0] !== 1) throw new Error('The connection would create a loop or disconnect a step.');
      for (const node of order) {
        for (const edge of edges.filter(edge => edge.from === node)) {
          if (--inbound[edge.to - 1] === 0) order.push(edge.to);
        }
      }
      if (order.length !== numbers.length) throw new Error('The connection would create a loop or disconnect a step.');
      const positions = new Map(order.map((number, index) => [number, index + 1]));
      return validateDiagram({ ...diagram, steps: order.map(number => diagram.steps[number - 1]),
        edges: edges.map(edge => ({ ...edge, from: positions.get(edge.from), to: positions.get(edge.to) }))
      }, expanded ? 24 : 12, expanded ? 72 : 36);
    }
    return validateDiagram({ ...diagram, edges }, expanded ? 24 : 12, expanded ? 72 : 36);
  }

  function saveWorkflowConnection(state, expansion, diagram, turns = state.turns) {
    const changes = expansion
      ? { expansion: { ...expansion, workflow: diagram, verified: false, handoffEdited: true,
          updatedAt: new Date().toISOString(), diagramChanged: true, pendingRelatedModels: existingWorkflowModels(state) } }
      : { diagram, revision: state.revision + 1, confirmedRevision: null };
    const type = expansion ? 'expanded' : 'blueSky';
    const previous = expansion?.workflow ?? state.diagram;
    const layout = state.workflowLayouts?.[type];
    if (layout?.key === workflowLayoutKey(previous)) {
      const positions = {};
      for (const [index, offset] of Object.entries(layout.positions)) {
        if (index === 'start') { positions.start = offset; continue; }
        const boundary = index.startsWith('end:');
        const oldIndex = boundary ? Number(index.slice(4)) : Number(index) - 1;
        const nextIndex = diagram.steps.indexOf(previous.steps[oldIndex]);
        const stepIndex = nextIndex < 0 ? oldIndex : nextIndex;
        if (boundary && !diagram.edges.some(edge => edge.from === stepIndex + 1)) positions['end:' + stepIndex] = offset;
        if (!boundary) positions[stepIndex + 1] = offset;
      }
      function remapEdgeOffsets(offsets = {}) {
        const next = {};
        for (const [index, offset] of Object.entries(offsets)) {
          const old = previous.edges[Number(index)];
          if (!old) continue;
          const from = diagram.steps.indexOf(previous.steps[old.from - 1]) + 1;
          const to = diagram.steps.indexOf(previous.steps[old.to - 1]) + 1;
          const nextIndex = diagram.edges.findIndex(edge => edge.from === (from || old.from) && edge.to === (to || old.to));
          if (nextIndex >= 0) next[nextIndex] = offset;
        }
        return next;
      }
      const nextLayout = { ...layout, key: workflowLayoutKey(diagram), positions,
        bends: remapEdgeOffsets(layout.bends), labels: remapEdgeOffsets(layout.labels), comments: remapEdgeOffsets(layout.comments) };
      changes.workflowLayouts = { ...state.workflowLayouts, [type]: nextLayout };
    }
    return saveProblem({ ...state, ...changes, turns });
  }

  function rewireHandoff(diagram, message, expanded = false) {
    const words = decisionKey(message);
    const command = words.match(/\b(?:pass control|wire|rewire|connect|redirect|route|link)\b(.*?)\bto\b\s+(.+)$/);
    if (!command) return null;
    const before = words.slice(0, command.index) + ' ' + command[1];
    const after = command[2].split(/\b(?:instead of|rather than|without going through|bypassing)\b/, 1)[0];
    const find = text => diagram.steps.flatMap((step, index) =>
      (' ' + text.trim() + ' ').includes(' ' + decisionKey(step.label) + ' ') ? [index + 1] : []);
    const sources = find(before), targets = find(after);
    if (sources.length !== 1 || targets.length !== 1) return null;
    const [from] = sources, [to] = targets;
    const fromName = diagram.steps[from - 1].label, toName = diagram.steps[to - 1].label;
    const outgoing = diagram.edges.filter(edge => edge.from === from);
    if (outgoing.some(edge => edge.to === to)) return { reply: 'The diagram already connects “' + fromName + '” to “' + toName + '”.' };
    if (outgoing.length !== 1) {
      return { reply: '“' + fromName + '” does not have one outgoing connection to replace.' };
    }
    try {
      const updated = changeConnection(diagram, diagram.edges.indexOf(outgoing[0]), to, expanded);
      return { diagram: updated, reply: 'Updated the diagram: “' + fromName + '” now goes directly to “' + toName + '”.' };
    } catch (error) {
      return { reply: error.message };
    }
  }

  async function send(answerMessage) {
    const inline = typeof answerMessage === 'string' && !!answerMessage;
    const message = inline ? answerMessage : promptField.value.trim();
    if (requesting) return;
    if (!message) { banner.textContent = 'Describe the need or ask a question.'; return; }
    const state = problemState();
    const expansion = currentExpansion(state);
    const displayed = expansion?.workflow ?? state.diagram;
    // A request for guidance is not a correction or approval. Do not call the
    // drafting model, invalidate the revision or generate a backlog on a question.
    // The successful-path editor has neither the retained scenarios nor their
    // decisions. Use the same guarded expansion as the verification button.
    const updateRequest = !inline && state.triage && requestsExpansion(message);
    if (updateRequest) {
      const guide = discoveryGuide(state);
      if (guide.stage === 'verify' && (!expansion || (expansion.workflowKept && !expansion.verified))) {
        if (!accessField.value) {
          banner.textContent = 'Open Project and enter your AI access code. Your message is still here.';
          return;
        }
        promptField.value = '';
        return openExpansion(state, false, message);
      }
    }
    const triageRequest = !inline && requestsTriage(message, state);
    if (triageRequest && canStartTriage(state) &&
        (!state.triage || state.triage.workflowRevision === state.revision)) {
      return openTriage(state, false, message);
    }
    if (!inline && (updateRequest || triageRequest || asksForNextStep(message))) {
      const rememberStart = triageRequest && state.diagram && !state.triage && !workflowReady(state);
      const prefix = triageRequest && !state.diagram ? 'Scenario Triage needs a confirmed workflow. ' : '';
      const guide = discoveryGuide(state, rememberStart);
      const reply = updateRequest && expansion && guide.stage === 'verified'
        ? 'The expanded workflow already uses your saved decisions. I’ve opened it for review. To change a path, tell me which connection to change.'
        : guide.reply;
      const turns = [...(state.turns ?? []), {speaker:'You', message},
        {speaker:'Athena', message:prefix + reply,
          ...(rememberStart ? { startTriageRevision:state.revision } : {})}];
      if (!saveProblem({ ...state, turns })) return;
      banner.textContent = '';
      promptField.value = '';
      render();
      revealConversation();
      if (updateRequest && guide.stage === 'decision') {
        await openTriage(problemState());
        byId('triage-decision-' + firstUnansweredScenario(state.triage).id)?.focus();
      } else if (updateRequest && expansion) showExpansion();
      return;
    }
    const handoff = !inline && displayed && rewireHandoff(displayed, message, !!expansion);
    if (handoff) {
      if (handoff.diagram) {
        const turns = [...(state.turns ?? []), { speaker: 'You', message }, { speaker: 'Athena', message: handoff.reply }];
        if (!saveWorkflowConnection(state, expansion, handoff.diagram, turns)) return;
        promptField.value = '';
        render();
      }
      banner.textContent = handoff.diagram ? '' : handoff.reply;
      if (handoff.diagram) revealConversation();
      return;
    }
    if (!accessField.value) {
      banner.textContent = 'Open Project and enter your AI access code. Your message is still here.';
      return;
    }

    const previous = diagnosticState;
    const viewKey = promptView?.key;
    requesting = true;
    const pending = promptField.value;
    if (!inline) promptField.value = '';
    promptField.readOnly = true;
    byId('diagnostic-send').disabled = true;
    banner.textContent = 'Athena is reviewing your workflow…';
    let saved = false;
    let problemSituation;
    try {
      const result = await askAthena({
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Athena-Access-Code': accessField.value },
        body: JSON.stringify({ phase: 'workflow', message, context: {
          progress: { revision:state.revision, confirmedRevision:state.confirmedRevision,
            capability:assignedCapability(state)?.name ?? null, scenarioRevision:state.triage?.workflowRevision ?? null,
            nextStage:discoveryGuide(state).stage },
          brief: state.brief || message, turns: state.turns ?? [], diagram: state.diagram, evaluation: state.evaluation
        } })
      });
      const offer = !inline && state.diagram && !state.triage && offeredTriage({
        ...state, turns:[{speaker:'Athena', message:result.reply}]
      });
      const diagram = result.workflow ? validateDiagram(result.workflow) : null;
      if (diagram && workflowIssue(diagram)) throw new Error(workflowIssue(diagram) + ' No changes were made. Please retry.');
      const changed = diagram && !sameWorkflow(diagram, state.diagram);
      if (offer) result.reply = changed
        ? 'I’ve changed the workflow. Check the new revision before starting Scenario Triage.'
        : discoveryGuide(state).reply;
      if (previous !== diagnosticState || problemState() !== state) throw new Error('The workflow changed. Please review it and retry.');
      if (inline && !changed) throw new Error(result.reply + ' No workflow changes were applied. Your answers are still here.');
      problemSituation = { ...state, brief: state.brief || message,
        ...(changed ? { diagram, revision: state.revision + 1, confirmedRevision: null } : {}),
        turns: [...(state.turns ?? []), { speaker: 'You', message }, { speaker: 'Athena', message: result.reply }] };
      saved = saveProblem(problemSituation, previous);
      if (saved) banner.textContent = '';
    } catch (error) {
      banner.textContent = error.message;
    } finally {
      requesting = false;
      if (!saved && !inline) {
        if (promptView?.key === viewKey) promptField.value = pending;
        else if (!inputDrafts.get(viewKey)) inputDrafts.set(viewKey, pending);
      }
      promptField.readOnly = false;
      byId('diagnostic-send').disabled = false;
      render();
      if (!inline && promptView?.key === viewKey) {
        if (saved) revealConversation();
        else banner.scrollIntoView({ block: 'nearest' });
      }
      if (inline && problemState() === (saved ? problemSituation : state)) {
        const feedback = document.querySelector('.workflow-decisions [role="status"]');
        if (feedback) {
          feedback.textContent = saved ? 'Workflow updated. Review the remaining questions.' : banner.textContent;
          feedback.scrollIntoView({ block: 'center' });
        } else if (saved) {
          banner.textContent = 'Workflow updated. All decisions resolved. Review and confirm the workflow.';
          byId('confirm-workflow')?.focus();
        }
      }
    }
  }

  function validateSaved(state) {
    if (!state || typeof state.brief !== 'string' || !Number.isInteger(state.revision) || state.revision < 0 ||
        (state.confirmedRevision !== null && state.confirmedRevision !== state.revision) ||
        (state.diagram === null && state.revision !== 0)) {
      throw new Error('The saved workflow record is invalid.');
    }
    if (state.turns !== undefined && (!Array.isArray(state.turns) || !state.turns.every(turn =>
      typeof turn?.speaker === 'string' && typeof turn.message === 'string'))) {
      throw new Error('The saved workflow conversation is invalid.');
    }
    if(state.storyQuestions!==undefined && (!Array.isArray(state.storyQuestions) ||
      !state.storyQuestions.every(q=>typeof q?.storyId==='string' && typeof q.question==='string' &&
        typeof q.answer==='string' && typeof q.deferred==='boolean'))) throw Error('Invalid story review.');
    if(state.enabledModels!==undefined && (!Array.isArray(state.enabledModels) ||
        !state.enabledModels.every(k=>Object.hasOwn(optionalModels,k)))) throw Error('Invalid model selection.');
    if(state.storyCriteria && (!Array.isArray(state.storyCriteria.items) || !state.storyCriteria.items.length ||
        !state.storyCriteria.items.every(c=>Array.isArray(c?.storyIds) && ['given','when','then'].every(k=>typeof c[k]==='string'))))
      throw Error('Invalid story acceptance criteria.');
    if (state.diagram !== null) validateDiagram(state.diagram);
    if (state.capabilityAssignment !== undefined && (!state.capabilityAssignment ||
        typeof state.capabilityAssignment.id !== 'string' || typeof state.capabilityAssignment.confirmed !== 'boolean')) {
      throw new Error('The saved capability assignment is invalid.');
    }
    if (state.evaluation !== undefined && (!state.evaluation ||
        typeof state.evaluation.inaction !== 'string' || typeof state.evaluation.value !== 'string')) {
      throw new Error('The saved impact and value statements are invalid.');
    }
    for (const view of ['component', 'messaging']) {
      const draft = state[view + 'Model'];
      const decisions = state[view + 'Answers'];
      if (draft !== undefined && (!Array.isArray(draft?.openQuestions) ||
          (view === 'component' && (!Array.isArray(draft.entities) || !Array.isArray(draft.relationships) ||
            !draft.entities.every(item => Array.isArray(item?.attributes)))) ||
          (view === 'messaging' && (!Array.isArray(draft.participants) || !Array.isArray(draft.flows) ||
            !draft.flows.length || !draft.flows.every(flow => Array.isArray(flow?.messages) && flow.messages.length))))) {
        throw new Error('The saved ' + view + ' model is invalid.');
      }
      if (decisions !== undefined && (!Array.isArray(decisions) || !decisions.every(item =>
        typeof item?.question === 'string' && typeof item.answer === 'string' && typeof item.applied === 'boolean'))) {
        throw new Error('The saved ' + view + ' decisions are invalid.');
      }
    }
    if (state.workflowLayouts !== undefined) {
      const points = (value, allowBoundary = false) => value && Object.entries(value).every(([index, point]) =>
        (/^\d+$/.test(index) || (allowBoundary && /^(?:start|end:\d+)$/.test(index))) && Array.isArray(point) && point.length === 2 && point.every(Number.isFinite));
      for (const type of ['blueSky', 'expanded']) {
        const layout = state.workflowLayouts?.[type];
        if (layout !== undefined && (typeof layout?.key !== 'string' || !Number.isFinite(layout.width) ||
            !points(layout.positions, true) || !points(layout.bends) ||
            !points(layout.labels ?? {}) || !points(layout.comments ?? {}))) throw new Error('The saved workflow layout is invalid.');
      }
    }
    if (state.impactAssessment !== undefined &&
        (typeof state.impactAssessment?.approved !== 'boolean' || !state.impactAssessment.items ||
         !Object.values(state.impactAssessment.items).every(item => typeof item?.source === 'string' &&
           ['approved', 'not-applicable'].includes(item.status)))) {
      throw new Error('The saved impact assessment checklist is invalid.');
    }
    if (state.acceptanceReview !== undefined && (typeof state.acceptanceReview?.source !== 'string' ||
        !Array.isArray(state.acceptanceReview.decisions) || !state.acceptanceReview.decisions.every(item =>
          typeof item?.scenarioId === 'string' && ['approved', 'rejected'].includes(item.status) &&
          typeof item.reason === 'string'))) {
      throw new Error('The saved acceptance criteria review is invalid.');
    }
    if (state.informationAnswers !== undefined && (!Array.isArray(state.informationAnswers) ||
        !state.informationAnswers.every(item => typeof item?.question === 'string' &&
          typeof item.answer === 'string' && typeof item.applied === 'boolean'))) {
      throw new Error('The saved information model answers are invalid.');
    }
    if (state.informationModel !== undefined && (!Array.isArray(state.informationModel?.entities) ||
        !state.informationModel.entities.every(item => Array.isArray(item?.attributes)) ||
        !Array.isArray(state.informationModel.relationships) || !Array.isArray(state.informationModel.openQuestions))) {
      throw new Error('The saved information model is invalid.');
    }
    if (state.mockupStyleReference !== undefined && (
        typeof state.mockupStyleReference?.name !== 'string' ||
        typeof state.mockupStyleReference?.dataUrl !== 'string' ||
        state.mockupStyleReference.dataUrl.length > 450000 ||
        !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(state.mockupStyleReference.dataUrl))) {
      throw new Error('The saved mockup style reference is invalid.');
    }
    if (state.triage !== undefined && (!state.triage || !Number.isInteger(state.triage.workflowRevision) ||
        !Array.isArray(state.triage.scenarios) || !state.triage.scenarios.every(item =>
          typeof item?.id === 'string' && typeof item.title === 'string' && Array.isArray(item.steps) &&
          ['retained', 'excluded'].includes(item.disposition)))) {
      throw new Error('The saved scenario backlog is invalid.');
    }
  }

  function validateItems(items) {
    if (!Array.isArray(items) || !items.every(item => typeof item?.id === 'string' &&
        typeof item.name === 'string' && item.name.trim()) ||
        new Set(items.map(item => item.id)).size !== items.length) {
      throw new Error('The saved problem situation list is invalid.');
    }
    for (const item of items) {
      if(item.uml && (!Array.isArray(item.uml.links) ||
        !item.uml.links.every(l=>typeof l?.id==='string' && l.id!==item.id && ['include','extend'].includes(l.kind)) ||
        (item.uml.roles!=null && (!Array.isArray(item.uml.roles) || !item.uml.roles.every(role=>typeof role==='string')))))
        throw Error('Invalid use case relationships.');
      if(item.requirementVersions!==undefined && (!Array.isArray(item.requirementVersions) ||
        !item.requirementVersions.every((v,i)=>v?.number===i+1 && v.data?.useCase?.id===item.id &&
          v.data.state && Array.isArray(v.data.assessment)))) throw Error('Invalid requirements history.');
      validateSaved(item.state);
    }
  }

  function selectProblem(id) {
    const items = problemItems();
    if (requesting || (!showUseCaseDiagram && relatedView === 'workflow' && selectedProblem()?.id === id) || !items.some(item => item.id === id)) return;
    const namedItems = items.map(item => item.id === id ? { ...item, useCaseName: useCaseName(item) } : item);
    if (!saveItems(namedItems, id)) { renderItems(true); return; }
    showUseCaseDiagram = false;
    relatedView = 'workflow';
    modelStatus = '';
    banner.textContent = '';
    triageOpen = !!problemState().triage && !currentExpansion(problemState());
    render();
    byId('workflow-title')?.focus();
  }

  byId('new-problem').addEventListener('click', () => {
    if (requesting) return;
    nameInput.value = '';
    nameError.textContent = '';
    const parent = diagramParent();
    byId('case-type').value = /reporting|monitor.*report/i.test(parent?.name || '') ? 'Reporting' : 'Functional';
    byId('new-problem-heading').textContent = parent ? 'New use case under ' + parent.name : 'New use case';
    newModels.querySelectorAll('input:enabled').forEach(box=>box.checked=defaults.includes(box.value));
    setType();
    nameDialog.showModal();
    nameInput.focus();
  });
  byId('cancel-new-problem').addEventListener('click', () => nameDialog.close());
  byId('new-problem-form').addEventListener('submit', event => {
    event.preventDefault();
    const name = nameInput.value.trim();
    const items = problemItems();
    if (!name || items.some(item => useCaseName(item).toLowerCase() === name.toLowerCase())) {
      nameError.textContent = name ? 'A use case already has that name.' : 'Enter a name.';
      return;
    }
    const id = crypto.randomUUID();
    const state = { ...emptyProblem, turns: [] };
    const parent = diagramParent();
    if(byId('case-type').value==='Functional') state.enabledModels=readModels(newModels);
    if (parent) state.capabilityAssignment = { id: parent.id, confirmed: true };
    if (!saveItems([...items, { id, name, type: byId('case-type').value, state }], id)) {
      nameError.textContent = 'Athena could not save the new problem situation.';
      return;
    }
    nameDialog.close();
    relatedView = 'workflow';
    showUseCaseDiagram = false;
    banner.textContent = '';
    triageOpen = false;
    render();
    promptField.focus();
  });

  for (const button of areaButtons) {
    button.addEventListener('click', () => {
      if (requesting || !editor.hidden || (activeArea === button.dataset.area && activeArea !== 'problem')) return;
      if (activeArea === 'capability' && !saveDiagnostic({
        ...diagnosticState,
        root: rootForm.hidden ? diagnosticState.root : currentRoot(),
        draft: currentDraft()
      })) return;
      activeArea = button.dataset.area;
      relatedView = 'workflow';
      modelStatus = '';
      showUseCaseDiagram = activeArea === 'problem';
      useCaseCapabilityId = null;
      banner.textContent = '';
      renderDiagnostic();
      if (activeArea === 'capability') renderOverview();
    });
  }

  window.athenaWorkflow = {
    recordExport, render, send, validateSaved, validateItems, resetProject, updateNavigation,
    openCapabilityUseCases,
    capabilitySelected: () => activeArea === 'capability',
    assignmentContext: () => activeArea === 'capability' && !!problemState().capabilityAssignment,
    problemSelected: () => activeArea === 'problem' && !showUseCaseDiagram && relatedView === 'workflow'
  };
  resetProject();
  renderDiagnostic();
  if (activeArea === 'capability') renderOverview();
})();
