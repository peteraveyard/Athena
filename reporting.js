(() => {
  // Keys are persisted. Append prompts to preserve the IDs of earlier questions.
  const guides = [
    ['Performance','How well are we doing?',
      'What are we trying to achieve?', 'How do we measure success?', 'What targets have we set?',
      'Are we meeting our targets?', 'Where are we underperforming?', 'Where are we exceeding expectations?',
      'How does performance compare with previous periods?', 'How does performance vary across business units?',
      'What factors influence performance?'],
    ['Volume','How much activity takes place?', 'What should we count as one unit of activity?', 'How many units do we process each period?', 'When is activity highest?', 'How much work remains outstanding?'],
    ['Financial','What do we earn and spend?', 'What revenue do we generate?', 'Which costs contribute most to spending?', 'Which products or services are most profitable?', 'How do actual figures compare with budget?'],
    ['Efficiency','How well do we use resources?', 'How long does each activity take?', 'Where does work wait?', 'What does each completed unit cost?', 'How much effort goes into rework?'],
    ['Quality','Are outcomes meeting expectations?', 'What counts as a satisfactory outcome?', 'How often do we get it right first time?', 'Which defects recur?', 'How many complaints do we receive?'],
    ['Compliance','Are we meeting our obligations?', 'Which obligations fall due soon?', 'Which are overdue?', 'Where is evidence missing?', 'Which breaches remain unresolved?'],
    ['Risk','What could go wrong?', 'Which risks have the greatest potential impact?', 'How likely is each risk?', 'Which warning signs are increasing?', 'Which controls are failing?'],
    ['Exceptions','What needs attention?', 'What falls outside agreed limits?', 'Which transactions failed?', 'How long have exceptions been open?', 'Which exceptions need escalation?'],
    ['Trends','What is changing over time?', 'Which measures are rising or falling?', 'How do results compare with the same period last year?', 'Which seasonal patterns recur?', 'When did the pattern change?'],
    ['Forecasting','What is likely to happen?', 'What demand do we expect and over what period?', 'Which assumptions drive the forecast?', 'How might alternative scenarios change the outcome?', 'How accurate were previous forecasts?'],
    ['Capacity','Can we meet demand?', 'What capacity is available?', 'How much capacity is in use?', 'Where are the bottlenecks?', 'When will demand exceed capacity?'],
    ['Customer behaviour','How do customers interact with us?', 'How many customers are new or returning?', 'How frequently do customers return?', 'Which channels do customers use?', 'Where do customers abandon the process?'],
    ['Other','What else do stakeholders need to know?']
  ];
  let dialog;
  function createContainer(tag) {
  dialog = document.createElement(tag);
  dialog.id = 'reports';
  dialog.setAttribute('aria-labelledby','report-heading');
  return dialog;
  }
  const style = document.createElement('style');
  style.textContent = `
    #reports{width:min(860px,95vw);max-height:90dvh;border:0;border-radius:16px;padding:0;color:#172239;background:#f6f7fb}
    #reports::backdrop{background:#101a30aa}
    #reports form{display:flex;flex-direction:column;max-height:89dvh;margin:0}
    #reports section{overflow:auto;padding:20px 26px;display:block}
    #reports .bar{display:flex;align-items:center;gap:10px;padding:16px 24px;background:white;flex-wrap:wrap}
    #reports .grow{flex:1}
    #reports h2{margin:4px 0;font-size:22px}
    #reports p{margin:6px 0 16px;white-space:pre-wrap;overflow-wrap:anywhere}
    #reports .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:9px}
    #reports label{display:block;color:inherit;font-size:14px;font-weight:600;margin:10px 0}
    #reports label.pick{display:flex;background:white;align-items:flex-start;gap:10px;padding:12px;border:1px solid #dce0eb;border-radius:9px;cursor:pointer;margin:0}
    #reports .pick:has(:checked){border-color:#7656cb;background:#f3efff}
    #reports small{display:block;font-weight:400;color:#546079;font-size:13px;margin-top:4px}
    #reports input[type=checkbox]{width:17px;height:17px;flex:none;margin:1px;accent-color:#6341bd}
    #reports textarea,#reports select,#reports input[type=text]{display:block;width:100%;padding:10px;border-radius:6px;border:1px solid #b8c1d2;margin-top:5px;font:inherit;font-weight:400;background:white;color:inherit}
    #reports button{padding:9px 14px;border-radius:8px;cursor:pointer}
    #reports button:disabled{opacity:.45;cursor:default}
    #reports article{padding:14px;background:white;margin-bottom:10px;border-radius:8px}
  `;
  document.head.append(style);
  let state, page, status, body, next, dirty, context;
  function el(parent, tag, text='', cls='') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = cls;
    parent.append(node);
    return node;
  }
  function button(parent, text, action, cls='') {
    const b = el(parent,'button',text,cls);
    b.type = 'button';
    b.onclick = action;
    return b;
  }
  function save() {
    dirty = context ? !context.save(structuredClone(state)) : !saveDiagnostic({...diagnosticState, reporting: structuredClone(state)});
    if (status?.isConnected) status.textContent = dirty ? 'Save failed. Retry before closing.' : 'Saved to project';
    if (!dirty && context) refreshTasks();
    return !dirty;
  }
  function pick(parent, title, hint, checked, change) {
    const row = el(parent,'label','','pick');
    const box = el(row,'input');
    box.type = 'checkbox';
    box.checked = checked;
    const name = el(row,'span',title);
    if (hint) el(name,'small',hint);
    box.onchange = () => { change(box.checked); save(); };
    return box;
  }
  function field(label, object, key, options) {
    const row = el(body,'label',label);
    const control = el(row,options ? 'select' : 'textarea');
    if (options) {
      control.add(new Option('Choose availability',''));
      options.forEach(value => control.add(new Option(value,value)));
    } else control.rows = 2;
    control.value = object[key] || '';
    control.required = true;
    control.oninput = () => {
      object[key] = control.value;
      control.setCustomValidity(control.value.trim() ? '' : 'Enter a response.');
      save();
    };
    return control;
  }
  // Original guide keys remain stable so saved question IDs survive renames.
  function catalogue() {
    return diagnosticState.reportCategories ?? guides.map(([id,hint])=>({id,name:id,hint}));
  }
  function categoryName(id) {
    return catalogue().find(c=>c.id===id)?.name ?? id;
  }
  function linkedReports(id) {
    const uses = report => report && (
      report.categories?.includes(id) || report.custom?.[id]?.length ||
      report.page === 'review:'+id ||
      [...(report.dismissed || []), ...Object.keys(report.answers || {}),
        ...Object.keys(report.wording || {})].some(key=>key.startsWith(id+'-'))
    );
    const matches = (diagnosticState.problemSituations || [])
      .filter(item=>uses(item.state.reporting)).map(item=>item.useCaseName || item.name);
    if (uses(diagnosticState.reporting)) matches.push('Earlier reporting draft');
    if (uses(diagnosticState.problemSituation?.reporting)) matches.push('Earlier use case');
    if (uses(state) && !matches.length) matches.push('Current report');
    return matches;
  }
  function manageCategories() {
    const panel = el(document.body,'dialog');
    panel.id = 'category-manager';
    panel.setAttribute('aria-label','Manage categories');
    panel.style.cssText = 'width:min(650px,94vw);max-height:85dvh;padding:22px;border:0;border-radius:14px;color:#172239';
    el(panel,'style',`
      #category-manager::backdrop{background:#17223988}
      #category-manager .cat-row{display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #e0e4ee}
      #category-manager .cat-row div{flex:1;min-width:0;overflow-wrap:anywhere}
      #category-manager small{display:block;color:#546079;margin-top:4px}
      #category-manager button{padding:8px 12px;border-radius:7px}
      #category-manager button:disabled{opacity:.45;cursor:not-allowed}
      #category-manager input{width:100%;padding:10px;margin:6px 0 12px;border:1px solid #bbc4d5;border-radius:6px}
    `);
    const content = el(panel,'div');
    const error = el(panel,'p');
    error.setAttribute('role','alert');
    error.style.color = '#912d38';
    function commit(next) {
      if (!saveDiagnostic({...diagnosticState, reportCategories:next})) {
        error.textContent = 'Could not save category changes. Please retry.';
        return;
      }
      list();
    }
    function edit(category) {
      content.replaceChildren();
      error.textContent = '';
      el(content,'h2',category ? 'Edit category' : 'Add category');
      const form = el(content,'form');
      const name = el(el(form,'label','Category name'),'input');
      name.required = true;
      name.maxLength = 100;
      name.value = category?.name || '';
      const hint = el(el(form,'label','Guiding question (optional)'),'input');
      hint.value = category?.hint || '';
      hint.maxLength = 240;
      if (!category) el(form,'p','Add stakeholder questions when you review this category in each report.');
      const actions = el(form,'div','','actions');
      button(actions,'Cancel',list);
      el(actions,'button','Save category','primary').type = 'submit';
      form.onsubmit = event=>{
        event.preventDefault();
        const value = name.value.trim().replace(/\s+/g,' ');
        if (!value || catalogue().some(c=>c.id!==category?.id && c.name.toLowerCase()===value.toLowerCase())) {
          error.textContent = value ? 'That category name is already in use.' : 'Enter a category name.';
          name.focus();
          return;
        }
        const updated = {id:category?.id || crypto.randomUUID(),name:value,hint:hint.value.trim()};
        commit(category ? catalogue().map(c=>c.id===updated.id ? updated : c) : [...catalogue(),updated]);
      };
      panel.scrollTop = 0;
      name.focus();
    }
    function list() {
      content.replaceChildren();
      error.textContent = '';
      const top = el(content,'div','','cat-row');
      el(top,'div','Manage categories · '+activeProject().name);
      button(top,'Add category',()=>edit(null),'primary');
      button(top,'Done',()=>panel.close());
      el(content,'p','Changes apply to every report in this project. Categories with linked work can be renamed but cannot be deleted.');
      for (const category of catalogue()) {
        const row = el(content,'div','','cat-row');
        const label = el(row,'div',category.name);
        const links = linkedReports(category.id);
        if (links.length) el(label,'small','Used by '+links.join(', '));
        button(row,'Edit',()=>edit(category));
        const remove = button(row,'Delete',()=>{
          if (linkedReports(category.id).length) return;
          if (confirm('Delete “'+category.name+'” from this project?')) {
            commit(catalogue().filter(c=>c.id!==category.id));
          }
        });
        remove.disabled = !!links.length;
      }
    }
    panel.onclose = ()=>{panel.remove();render();};
    list();
    panel.showModal();
  }
  const selected = () => catalogue().filter(c=>state.categories.includes(c.id))
    .map(c=>guides.find(([key])=>key===c.id) || [c.id,c.hint]);
  function questions([name,,...prompts]) {
    const rows = [...prompts,...(state.custom[name] || [])].map((text,i) => ({
      id:name+'-'+(i+1), text:state.wording?.[name+'-'+(i+1)] ?? text, name
    }));
    // Keep persisted question IDs independent of display order.
    const order = state.questionOrder?.[name];
    if (!order) return rows;
    const rank = new Map(order.map((id,i)=>[id,i]));
    return rows.sort((a,b)=>(rank.get(a.id) ?? Infinity)-(rank.get(b.id) ?? Infinity));
  }
  function editQuestion(q, label) {
    const adding = !label;
    const heading = adding ? 'Add question' : 'Edit question';
    const editor = el(document.body,'dialog');
    editor.style.cssText = 'width:min(520px,94vw);border:1px solid #dce0eb;border-radius:14px;padding:24px;color:#172239';
    editor.setAttribute('aria-label',heading);
    const form = el(editor,'form');
    const field = el(form,'label',heading);
    const input = el(field,'textarea');
    input.style.cssText = 'display:block;width:100%;margin:12px 0;padding:10px;font:inherit';
    input.rows = 4;
    input.value = adding ? '' : q.text;
    if (adding) el(form,'p','This question will come next in '+categoryName(q.name)+'. Your current answer will be kept.');
    if (!adding && state.answers[q.id]) el(form,'p','Your existing answers will be kept. Check they still apply after editing.');
    const alert = el(form,'p');
    alert.setAttribute('role','alert');
    const actions = el(form,'div','','actions');
    button(actions,'Cancel',()=>editor.close());
    const submit = el(actions,'button','Save question','primary');
    submit.type = 'submit';
    submit.disabled = adding;
    input.oninput = () => { submit.disabled = !input.value.trim(); };
    form.onsubmit = event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      if (adding) {
        const guide = selected().find(([id])=>id===q.name);
        const rows = questions(guide);
        const normal = value=>value.trim().replace(/\s+/g,' ').toLowerCase();
        const match = rows.find(row=>normal(row.text)===normal(text));
        if (match && !state.dismissed.includes(match.id)) {
          alert.textContent = 'This question is already included in this category.';
          return;
        }
        const before = state;
        state = structuredClone(before);
        const id = match?.id ?? q.name+'-'+(rows.length+1);
        if (match) toggle(state.dismissed,id,false);
        else (state.custom[q.name] ??= []).push(text);
        const order = rows.map(row=>row.id).filter(key=>key!==id);
        order.splice(order.indexOf(q.id)+1,0,id);
        (state.questionOrder ??= {})[q.name] = order;
        if (!save()) {
          state = before;
          alert.textContent = 'Could not save this question. Please retry.';
          return;
        }
        editor.close();
        render();
        status.textContent = match ? 'Question restored. It will come next.' : 'Question added. It will come next.';
        return;
      }
      const previous = state.wording;
      state.wording = {...previous, [q.id]:text};
      if (!save()) {
        state.wording = previous;
        alert.textContent = 'Could not save this question. Please retry.';
        return;
      }
      q.text = text;
      label.textContent = text;
      editor.close();
    };
    editor.onclose = () => editor.remove();
    editor.showModal();
    input.focus();
  }
  const retained = () => selected().flatMap(questions).filter(q => !state.dismissed.includes(q.id));
  function toggle(list,key,on) {
    if (on && !list.includes(key)) list.push(key);
    if (!on && list.includes(key)) list.splice(list.indexOf(key),1);
  }
  const roles = () => [...new Set((state.actors || '').split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean))];
  const ready = () => roles().length && state.purpose?.trim() && state.decisions?.trim();
  function evidence() {
    return {
      report:context.name, actors:roles(), purpose:state.purpose, decisions:state.decisions,
      questions:retained().map(q=>({id:q.id,question:q.text,category:categoryName(q.name),
        data:state.answers[q.id]?.data, availability:state.answers[q.id]?.availability})),
      presentation:{formats:state.formats,devices:state.devices,notes:state.notes || ''}
    };
  }
  function currentDraftMatches() {
    return state.requirements && JSON.stringify(state.requirements.input)===JSON.stringify(evidence());
  }
  function shared(host,input) {
    el(host,'h3','Shared presentation requirements');
    el(host,'p','PR-001 · '+input.presentation.formats.join(', ')+'\nPR-002 · '+input.presentation.devices.join(', ')+
      (input.presentation.notes ? '\nPR-003 · '+input.presentation.notes : ''));
  }
  function sourceLabel(story,input) {
    if (story.manual) return 'Source · Added manually to this use case';
    return story.sources.length ? story.sources.map(id=>{
      const q = input.questions.find(x=>x.id===id);
      return q ? q.category+' '+id.split('-').at(-1)+' · '+q.question+'\n'+q.data+' · '+q.availability : id;
    }).join('\n') : 'Source · Use case title — '+input.report;
  }
  async function generateStories() {
    const code = accessField.value.trim();
    if (!code) {status.textContent='Enter your AI access code in Project settings first.';return;}
    const input = evidence();
    const old = state.requirements;
    const host = dialog;
    const form = next.form;
    const original = state;
    const message = status;
    if (old && !confirm('Generate a revised draft from the current catalogue and decisions? Review the new wording before approving it.')) return;
    form.inert = true;
    message.textContent='Athena is drafting User Stories…';
    try {
      const response = await fetch('/api/diagnostic',{
        method:'POST',headers:{'Content-Type':'application/json','X-Athena-Access-Code':code},
        body:JSON.stringify({phase:'report-stories',message:'Generate reporting User Stories.',
          context:{...input, previous:old?.stories.filter(s=>!s.manual) || []}})
      });
      const result = await response.json();
      if (!host.isConnected || host!==dialog || !form.isConnected || original!==state) return;
      if (!response.ok) throw Error(result.error || 'Athena could not generate stories.');
      const ids = new Set(input.questions.map(q=>q.id));
      if (!Array.isArray(result.stories) || !result.stories.length ||
          !result.stories.every(s=>input.actors.includes(s.actor) && s.need?.trim() && s.benefit?.trim() &&
            Array.isArray(s.clarifications) && Array.isArray(s.sources) && s.sources.every(id=>ids.has(id))) ||
          input.questions.some(q=>!result.stories.some(s=>s.sources.includes(q.id)))) {
        throw Error('Some actors or question links were missing. Please retry generation.');
      }
      if (old && old.stories.some(row=>!row.manual && !result.stories.some(s=>s.previousId===row.id)) &&
          !confirm('The revision omits or combines earlier stories. Keep the previous draft in history and continue?')) {
        message.textContent='Current draft retained.';
        return;
      }
      let serial = state.rrSerial || 0;
      const used = new Set();
      const stories = result.stories.map(s=>{
        const prior = old?.stories.find(row=>!row.manual && row.id===s.previousId && !used.has(row.id));
        const id = prior?.id || 'RR-'+String(++serial).padStart(3,'0');
        used.add(id);
        const rules = (prior?.rules || []).filter(r=>r.answer?.trim()).map(r=>({...r}));
        for (const question of s.clarifications) {
          if (question.trim() && !rules.some(r=>r.question===question)) rules.push({question,answer:''});
        }
        return {id,actor:s.actor,need:s.need,benefit:s.benefit,sources:s.sources,
          inference:s.inference || (!s.sources.length ? 'Inferred from the report title.' : ''),
          rules,include:prior?.include ?? true};
      });
      if (old && !old.approval) state.previousDraft = structuredClone(old);
      state.rrSerial = serial;
      const manual = old ? old.stories.filter(s=>s.manual) : context.pendingStories;
      state.requirements = {input, stories:[...stories,...structuredClone(manual)]};
      go('stories');
    } catch (error) {
      message.textContent = error.message || 'Generation failed. Please retry.';
    } finally { form.inert = false; }
  }
  // Derive deferral from the saved revision so earlier finalisations work without rewriting history.
  function unansweredRules(draft) {
    return draft.stories.filter(s=>s.include).flatMap(s=>s.rules.filter(r=>!r.answer?.trim()));
  }
  function openRules(draft) {
    return draft.approval ? [] : unansweredRules(draft);
  }
  function showRule(card,rule,finalised=false) {
    el(card,'p',rule.question+'\n'+(rule.answer?.trim() || (finalised ? 'Deferred' : 'Open · No decision recorded')));
  }
  function finaliseStories() {
    const draft = state.requirements;
    if (!draft || draft.approval || !currentDraftMatches()) return;
    const included = draft.stories.filter(s=>s.include);
    if (!included.length || included.some(s=>!s.actor?.trim() || !s.need?.trim() || !s.benefit?.trim())) {
      status.textContent='Include at least one story and complete the actor, need and benefit.';
      status.scrollIntoView({block:'nearest'});
      return;
    }
    const history = state.approvals ??= [];
    const previousPage = state.page;
    delete draft.editingRevision;
    draft.approval = {scope:'stories-only',revision:history.length+1,at:new Date().toISOString()};
    history.push(structuredClone(draft));
    state.page='approval';
    if (!save()) {
      history.pop();
      delete draft.approval;
      state.page=previousPage;
      return;
    }
    render();
  }
  function startRevision(target) {
    const draft = state.requirements;
    draft.editingRevision = true;
    delete draft.approval;
    delete draft.approver;
    go(target);
  }
  function storySummary(draft, included, title, step) {
    const a = draft.approval;
    title.textContent='User Story summary';
    step.textContent='Finalised · Revision '+a.revision+' · '+new Date(a.at).toLocaleString('en-GB')+(a.by?' · '+a.by:'');
    el(body,'p',draft.input.purpose+'\nDecisions · '+draft.input.decisions);
    const deferred = [];
    const assumptions = [];
    for (const s of included) {
      const card = el(body,'article');
      el(card,'strong',s.id);
      el(card,'p','As the '+s.actor+', I want '+s.need.trim().replace(/[.,]$/,'')+', so that I '+s.benefit.trim().replace(/\.$/,'')+'.');
      const details = el(card,'details');
      el(details,'summary','Sources and decisions');
      el(details,'small',sourceLabel(s,draft.input));
      if (s.inference && !s.confirmed) assumptions.push(s.id+' · Assumption to check · '+s.inference);
      if (s.inference && s.confirmed) el(details,'p','Confirmed · '+s.inference);
      for (const r of s.rules) {
        if (r.answer?.trim()) showRule(details,r);
        else deferred.push(s.id+' · '+r.question);
      }
    }
    shared(body,draft.input);
    for (const [label,items] of [['Deferred business rules',deferred],['Assumptions to check',assumptions]]) {
      if (!items.length) continue;
      const pending = el(body,'details');
      el(pending,'summary',label+' ('+items.length+')');
      for (const item of items) el(pending,'p',item);
    }
    el(body,'small','User Stories saved. Business rules can be reviewed separately.');
    button(body,'Review business rules',()=>{
      const details = body.querySelectorAll('details');
      for (const section of details) section.open = true;
      details[0]?.scrollIntoView({block:'nearest'});
    });
    button(body,'Edit business rules',()=>startRevision(
      included.some(s=>s.inference && !s.confirmed) ? 'stories' : 'rules'
    ));
    button(body,'Start revision',()=>startRevision('stories'));
    next.textContent='Done';
  }
  function reviewStories(title,step) {
    const draft = state.requirements;
    const included = draft.stories.filter(s=>s.include);
    const open = openRules(draft).length;
    step.textContent = 'Reporting requirements · '+(draft.approval ? (open ? 'Stories finalised with open questions' : 'Approved') : 'Draft');
    title.textContent = {stories:'Review User Stories',rules:'Resolve business rules',approval:open ? 'Finalise User Stories' : 'Approve reporting requirements'}[page];
    const input = draft.input;
    const approved = draft.approval;
    if (approved?.scope==='stories-only') return storySummary(draft,included,title,step);
    if (!approved && page!=='approval') {
      const action = button(body,'Finalise User Stories',finaliseStories,'primary');
      action.disabled = !included.length;
      el(body,'small','Save the current wording and show a summary. No regeneration or further answers required.');
    }
    if (page==='stories') {
      el(body,'p','Keep one reporting need per story. Edit the actor, need and benefit, or untick a story to exclude it.');
      for (const s of draft.stories) {
        const card = el(body,'article');
        pick(card,'Include '+s.id,'',s.include,on=>{s.include=on;save();render();});
        el(card,'small',sourceLabel(s,input));
        if (!s.include) continue;
        const actor = el(el(card,'label','As the'),'select');
        new Set([...input.actors,s.actor]).forEach(role=>actor.add(new Option(role,role)));
        actor.value = s.actor;
        actor.onchange = ()=>{s.actor=actor.value;save();};
        for (const [key,label] of [['need','I want'],['benefit','So that I']]) {
          const box = el(el(card,'label',label),'textarea');
          box.rows=2;box.required=true;box.value=s[key];
          box.oninput=()=>{s[key]=box.value;box.setCustomValidity(box.value.trim()?'':'Enter a value.');save();};
        }
        if (s.inference) {
          el(card,'p','Assumption to check · '+s.inference);
          pick(card,'I confirm this assumption','',!!s.confirmed,on=>{s.confirmed=on;}).required=true;
        }
      }
      shared(body,input);
      next.disabled = !included.length;
      if (next.disabled) status.textContent='Retain at least one story.';
      next.textContent='Review business rules';
    } else if (page==='rules') {
      el(body,'p','Answer what you can. When you finalise your User Stories, Athena will defer any unanswered questions.');
      const count = el(body,'small');
      count.setAttribute('role','status');
      function updateCount() {
        const n = openRules(draft).length;
        count.textContent = n ? n+' open question'+(n===1?'':'s')+' · You can return to these later.' : 'No open questions';
        next.textContent = n ? 'Continue and defer unanswered questions' : 'Review for approval';
      }
      updateCount();
      for (const s of included) {
        const card = el(body,'article');
        el(card,'h3',s.id+' · '+s.need);
        if (!s.rules.length) el(card,'p','No outstanding questions identified.');
        for (const r of s.rules) {
          const box = el(el(card,'label',r.question),'textarea');
          box.rows=2;box.value=r.answer;box.placeholder='Optional · Defer until later';
          box.oninput=()=>{r.answer=box.value;updateCount();save();};
        }
      }
      const options = el(body,'details');
      el(options,'summary','Optional AI revision');
      button(options,'Regenerate User Stories from decisions',generateStories);

    } else {
      if (open) el(body,'p',open+' business-rule question'+(open===1?'':'s')+' will be deferred when you finalise these stories.');
      const revision = approved?.revision || (state.approvals?.length || 0)+1;
      el(body,'p','Revision '+revision+' · '+input.purpose+'\nDecisions · '+input.decisions);
      for (const s of draft.stories) {
        const card = el(body,'article');
        el(card,'strong',s.id+(s.include?'':' · Excluded'));
        el(card,'p','As the '+s.actor+', I want '+s.need.trim().replace(/[.,]$/,'')+', so that I '+s.benefit.trim().replace(/\.$/,'')+'.');
        el(card,'small',sourceLabel(s,input));
        if (s.include && s.inference) el(card,'p','Confirmed · '+s.inference);
        if (s.include) for (const rule of s.rules) showRule(card,rule,!!approved);
      }
      shared(body,input);
      if (approved) {
        el(body,'p',(open?'Finalised by ':'Approved by ')+approved.by+' · '+new Date(approved.at).toLocaleString('en-GB'));
        if (open) button(body,'Revisit open questions',()=>{
          delete draft.approval;
          delete draft.approver;
          go('rules');
        });
        button(body,'Start revision',()=>startRevision('stories'));
        next.textContent='Done';
      } else {
        if (!open) field('Approved by',draft,'approver');
        next.textContent=open?'Finalise User Stories':'Approve reporting requirements';
      }
    }
  }

  function pages() {
    return [...(context ? ['context'] : []),'categories', ...selected().map(([name])=>'review:'+name),
      ...retained().map(q=>'answer:'+q.id),'presentation','summary',...(context ? ['stories','rules','approval'] : [])];
  }
  function go(target) {
    delete state.modelView;
    state.page = target;
    if (save()) render();
  }
  function choices(title,key,values) {
    el(body,'h3',title);
    const grid = el(body,'div','','grid');
    values.forEach(v => pick(grid,v,'',state[key].includes(v),on => {
      toggle(state[key],v,on);
      next.disabled = !state.formats.length || !state.devices.length;
    }));
  }
  function refreshTasks() {
    if (!context) return;
    const stages = ['context','categories','review','answer','presentation','summary','stories','rules','approval'];
    let step = stages.indexOf(page.split(':')[0]);
    const draft = currentDraftMatches() ? state.requirements : null;
    const approval = draft?.approval;
    const open = draft ? openRules(draft).length : 0;
    if (approval) {
      step = stages.length;
    } else if (draft) {
      // Generated stories prove that catalogue review and generation have already happened.
      step = open ? 7 : 8;
    }
    context.tasks(step,open,approval?.scope==='stories-only',approval ? unansweredRules(draft).length : 0,
      window.reportModels.progress(state,!!draft));
  }
  function render() {
    page = pages().includes(state.page) ? state.page : "categories";
    if (context) {
      context.prompt(state.modelView || page);
      const modelView = window.reportModels.mount({
        host:dialog, state, context, save, render, current:!!currentDraftMatches(),
        open: target=>{delete state.modelView;go(target);},
        code:()=>accessField.value.trim()
      });
      if (modelView) {
        refreshTasks();
        return;
      }
    }
    if (context && !ready() && page!=='context') {
      state.resume=page;
      page='context';
    }
    const advanced = ['stories','rules','approval'].includes(page);
    if (advanced && !currentDraftMatches()) page='summary';
    if (advanced && currentDraftMatches() && state.requirements.approval) page='approval';
    const approved = page==='approval' && state.requirements?.approval;
    refreshTasks();
    dialog.replaceChildren();
    const form = el(dialog,'form');
    const top = el(form,'div','','bar');
    el(top,'strong','Reporting discovery · '+activeProject().name,'grow');
    if (!context) button(top,'Close',()=>{ if(save()) dialog.close(); });
    body = el(form,'section');
    const foot = el(form,'div','','bar');
    if (page!=='context' && (context || page!=='categories')) button(foot,'Back',()=>go(approved ? 'summary' : pages()[pages().indexOf(page)-1]));
    if (context && page!=='context' && page!=='summary' && !advanced)
      button(top,'Edit context',()=>{state.resume=page;go('context');});
    status = el(foot,'small','','grow');
    next = el(foot,'button','Continue','primary');
    next.type = 'submit';
    form.onsubmit = e => {
      e.preventDefault();
      if (page==='context') {
        if (!ready()) {status.textContent='Enter a role, purpose and decision.';return;}
        const resume = state.resume;
        delete state.resume;
        go(resume && pages().includes(resume) ? resume : 'categories');
        return;
      }
      if (page==='summary') {
        if (!context) {if(save()) dialog.close();return;}
        if (!currentDraftMatches()) {generateStories();return;}
        go(state.requirements.approval ? 'approval' : 'stories');
        return;
      }
      if (page==='approval') {
        if (approved) {if(save()) context.done();return;}
        const draft = state.requirements;
        if (openRules(draft).length) {finaliseStories();return;}
        if (!draft.approver?.trim() || !currentDraftMatches()) {status.textContent='Review the catalogue and enter the approver.';return;}
        const history = state.approvals ??= [];
        delete draft.editingRevision;
        draft.approval = {scope:openRules(draft).length?'stories-only':'requirements',revision:history.length+1,by:draft.approver.trim(),at:new Date().toISOString()};
        history.push(structuredClone(draft));
        if (!save()) {history.pop();delete draft.approval;return;}
        render();return;
      }
      go(pages()[pages().indexOf(page)+1]);
    };
    const step = el(body,'small');
    const title = el(body,'h2');
    title.id = 'report-heading';
    title.tabIndex = -1;
    if (page==='context') {
      step.textContent='Reporting discovery · Context';
      title.textContent='Who will use this report?';
      el(body,'p','Identify the people making decisions from '+context.name+'. Enter one role per line.');
      field('Actors',state,'actors').placeholder='Restaurant Manager';
      field('What is the purpose of this report?',state,'purpose');
      field('What decisions will it support?',state,'decisions');
      next.textContent=state.resume ? 'Continue' : 'Choose categories';
    } else if (page === 'categories') {
      step.textContent = '1 of 4 · Categories';
      title.textContent = 'What do stakeholders want to understand?';
      el(body,'p','Tick the categories to explore. You can return to change your selection.');
      const grid = el(body,'div','','grid');
      next.disabled = !selected().length;
      catalogue().forEach(({id:name,hint})=>pick(grid,categoryName(name),hint,state.categories.includes(name),on=>{
        toggle(state.categories,name,on);
        next.disabled = !selected().length;
      }));
      button(body,'Manage categories',manageCategories);
      next.textContent = 'Review questions';
    } else if (page.startsWith('review:')) {
      const guide = selected().find(([name])=>page==='review:'+name);
      const name = guide[0];
      step.textContent = '2 of 4 · Review category '+(selected().findIndex(g=>g[0]===name)+1)+' of '+selected().length;
      title.textContent = categoryName(name);
      el(body,'p',guide.length === 2 ? 'Add your own questions, one at a time. Untick any you decide to leave out.' : 'Untick questions that do not apply. Only the questions left ticked will be taken forward.');
      const list = el(body,'div','','grid');
      list.style.gridTemplateColumns = '1fr';
      const last = name === selected().at(-1)[0];
      function count() {
        next.disabled = last && !retained().length;
        next.textContent = guide.length === 2 && !questions(guide).length && retained().length ? 'Skip category' : last ? 'Answer questions ('+retained().length+')' : 'Next category';
      }
      questions(guide).forEach(q=>{
        const row = el(list,'div');
        row.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;overflow-wrap:anywhere';
        pick(row,q.text,'',!state.dismissed.includes(q.id),on=>{
          toggle(state.dismissed,q.id,!on);
          count();
        });
        button(row,'Edit',()=>editQuestion(q,row.querySelector('label span')));
      });
      count();
      const extra = el(body,'input');
      extra.type = 'text';
      extra.placeholder = 'Add a stakeholder question';
      extra.setAttribute('aria-label',extra.placeholder);
      const add = () => {
        if (!extra.value.trim()) return;
        (state.custom[name] ??= []).push(extra.value.trim());
        go(page);
      };
      button(body,'Add question',add);
      extra.onkeydown = e=>{if(e.key==='Enter'){e.preventDefault();add();}};
      extra.oninput = ()=>{next.disabled = !!extra.value.trim() || (last && !retained().length);};
    } else if (page.startsWith('answer:')) {
      const all = retained();
      const q = all.find(q=>page==='answer:'+q.id);
      step.textContent = '3 of 4 · '+categoryName(q.name)+' · Question '+(all.indexOf(q)+1)+' of '+all.length;
      title.textContent = q.text;
      const actions = el(body,'div','','actions');
      button(actions,'Edit question',()=>editQuestion(q,title));
      button(actions,'Add question',()=>editQuestion(q));
      const a = state.answers[q.id] ??= {};
      field('What data do you need to answer this question?',a,'data');
      field('Does this data exist?',a,'availability',
        ['Already available','Needs to be captured','Partly available','Unknown']);
      next.textContent = q === all.at(-1) ? 'Choose presentation' : 'Next question';
    } else if (page === 'presentation') {
      step.textContent = '4 of 4 · Presentation';
      title.textContent = 'How should people receive the information?';
      el(body,'p','Select all formats and devices that apply to this set of questions.');
      choices('Formats','formats',['Dashboard','PDF','Excel','CSV','Email','Other format']);
      choices('Devices','devices',['Desktop','Tablet','Mobile phone','Other device']);
      const notes = field('Other formats, devices or delivery requirements (optional)',state,'notes');
      notes.required = false;
      notes.oninput = ()=>{state.notes=notes.value;save();};
      next.disabled = !state.formats.length || !state.devices.length;
      next.textContent = 'Review catalogue';
      el(body,'small','Choose at least one format and one device to continue.');
    } else if (page!=='summary') {
      reviewStories(title,step);
    } else {
      step.textContent = 'Reporting discovery · Review';
      title.textContent = 'Business question catalogue';
      if (context) {
        el(body,'p',roles().join(', ')+'\nPurpose · '+state.purpose+'\nDecisions · '+state.decisions);
        button(body,'Edit context',()=>{state.resume='summary';go('context');});
      }
      button(body,'Edit categories and questions',()=>go('categories'));
      el(body,'h3','Presentation');
      el(body,'p',[state.formats.join(', '),state.devices.join(', '),state.notes].filter(Boolean).join('\n'));
      for (const q of retained()) {
        const a = state.answers[q.id] || {};
        const card = el(body,'article');
        el(card,'small',categoryName(q.name)+' · '+q.id.split('-').at(-1));
        el(card,'h3',q.text);
        el(card,'p','Data · '+(a.data || 'Unspecified')+'\nAvailability · '+(a.availability || 'Unknown'));
        const previous = [['Answer',a.answer],['Source or capture',a.source],['Owner',a.owner]]
          .filter(([,value])=>value);
        if (previous.length) {
          const notes = el(card,'details');
          el(notes,'summary','Previously recorded details');
          for (const [label,value] of previous) el(notes,'p',label+' · '+value);
        }
        button(card,'Edit response',()=>go('answer:'+q.id));
      }
      next.textContent = !context ? 'Done' : currentDraftMatches() ?
        (state.requirements.approval ? (state.requirements.approval.scope==='stories-only' ? 'View User Story summary' : 'View approved requirements') : 'Review User Stories') : 'Generate reporting User Stories';
      if (context && currentDraftMatches() && !state.requirements.approval) {
        button(body,'Finalise User Stories',finaliseStories);
        const options = el(body,'details');
        el(options,'summary','Optional AI revision');
        button(options,'Regenerate draft',generateStories);
      }
      if (context && state.requirements && !currentDraftMatches()) el(body,'p','The catalogue has changed. Generate a new draft for review.');
      if (context) for (const previous of [...(state.approvals || []),state.previousDraft].filter(Boolean)) {
        const history = el(body,'details');
        const a = previous.approval;
        el(history,'summary',a ? (a.scope==='stories-only'?'Finalised User Stories · Revision ':'Approved revision ')+a.revision+(a.by?' · '+a.by:'')+' · '+new Date(a.at).toLocaleDateString('en-GB') : 'Previous draft');
        for (const s of previous.stories) {
          const card = el(history,'article');
          el(card,'strong',s.id+(s.include ? '' : ' · Excluded'));
          el(card,'p','As the '+s.actor+', I want '+s.need+', so that I '+s.benefit);
          el(card,'small',sourceLabel(s,previous.input));
          if (s.include) for (const r of s.rules) showRule(card,r,!!a);
        }
        shared(history,previous.input);
      }
    }
    title.focus();
    body.scrollTop = 0;
  }
  function start(saved) {
    state = structuredClone(saved || {
      categories:[], dismissed:[], custom:{}, answers:{}, formats:[], devices:[], page:context ? 'context' : 'categories'
    });
    // Older builds removed the active approval when the user only viewed the rules.
    const draft = state.requirements;
    const last = state.approvals?.at(-1);
    if (context && draft && !draft.approval && !draft.editingRevision &&
        last?.approval?.scope==='stories-only' && currentDraftMatches() &&
        JSON.stringify(last.input)===JSON.stringify(draft.input) &&
        JSON.stringify(last.stories)===JSON.stringify(draft.stories)) {
      draft.approval = structuredClone(last.approval);
      state.page = 'approval';
    }
    if (context && !ready() && state.page!=='context') {state.resume=state.page;state.page='context';}
    dirty = false;
    render();
  }
  window.renderReportingCase = (host, saved, handlers) => {
    context = handlers;
    host.append(createContainer('div'));
    dialog.className = 'inline';
    start(saved);
  };
  byId('reporting-open').onclick = () => {
    const legacy = document.body.appendChild(document.createElement('dialog'));
    legacy.style.cssText = 'padding:0;border:0;border-radius:16px';
    const previous = { dialog, context, state, page, status, body, next, dirty };
    context = null;
    legacy.append(createContainer('div'));
    dialog.id = 'legacy-reports';
    const css = el(legacy,'style',style.textContent.replaceAll('#reports','#legacy-reports'));
    dialog.close = () => legacy.close();
    legacy.oncancel = e=>{if(dirty && !save()) e.preventDefault();};
    legacy.onclose = () => {
      legacy.remove();
      ({dialog, context, state, page, status, body, next, dirty} = previous);
    };
    legacy.showModal();
    start(diagnosticState.reporting);
  };
})();
