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
    status.textContent = dirty ? 'Save failed. Retry before closing.' : 'Saved to project';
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
    return [...prompts,...(state.custom[name] || [])].map((text,i) => ({
      id:name+'-'+(i+1), text:state.wording?.[name+'-'+(i+1)] ?? text, name
    }));
  }
  function editQuestion(q, label) {
    const editor = el(document.body,'dialog');
    editor.style.cssText = 'width:min(520px,94vw);border:1px solid #dce0eb;border-radius:14px;padding:24px;color:#172239';
    editor.setAttribute('aria-label','Edit question');
    const form = el(editor,'form');
    const field = el(form,'label','Edit question');
    const input = el(field,'textarea');
    input.style.cssText = 'display:block;width:100%;margin:12px 0;padding:10px;font:inherit';
    input.rows = 4;
    input.value = q.text;
    if (state.answers[q.id]) el(form,'p','Your existing answers will be kept. Check they still apply after editing.');
    const alert = el(form,'p');
    alert.setAttribute('role','alert');
    const actions = el(form,'div','','actions');
    button(actions,'Cancel',()=>editor.close());
    const submit = el(actions,'button','Save question','primary');
    submit.type = 'submit';
    input.oninput = () => { submit.disabled = !input.value.trim(); };
    form.onsubmit = event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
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
  function pages() {
    return ['categories', ...selected().map(([name])=>'review:'+name),
      ...retained().map(q=>'answer:'+q.id),'presentation','summary'];
  }
  function go(target) {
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
  function render() {
    page = pages().includes(state.page) ? state.page : 'categories';
    if (context) context.tasks(['categories','review','answer','presentation','summary'].indexOf(page.split(':')[0]));
    dialog.replaceChildren();
    const form = el(dialog,'form');
    const top = el(form,'div','','bar');
    el(top,'strong','Reporting discovery · '+activeProject().name,'grow');
    if (!context) button(top,'Close',()=>{ if(save()) dialog.close(); });
    body = el(form,'section');
    const foot = el(form,'div','','bar');
    if (page !== 'categories') button(foot,'Back',()=>go(pages()[pages().indexOf(page)-1]));
    status = el(foot,'small','','grow');
    next = el(foot,'button','Continue','primary');
    next.type = 'submit';
    form.onsubmit = e => {
      e.preventDefault();
      if (page === 'summary') { if(save()) { if(context) context.done(); else dialog.close(); } return; }
      go(pages()[pages().indexOf(page)+1]);
    };
    const step = el(body,'small');
    const title = el(body,'h2');
    title.id = 'report-heading';
    title.tabIndex = -1;
    if (page === 'categories') {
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
      button(body,'Edit question',()=>editQuestion(q,title));
      const a = state.answers[q.id] ??= {};
      field('What would answer this question for your organisation?',a,'answer');
      field('What data would you need?',a,'data');
      field('Does the data already exist in your system?',a,'availability',
        ['Already available','Needs to be captured','Partly available','Unknown']);
      field('Where is it held or how should it be captured?',a,'source');
      field('Who owns or will own the data?',a,'owner');
      el(body,'small','If a detail is unresolved, record what needs checking or who will confirm it.');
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
    } else {
      step.textContent = 'Reporting discovery · Review';
      title.textContent = 'Business question catalogue';
      button(body,'Edit categories and questions',()=>go('categories'));
      el(body,'h3','Presentation');
      el(body,'p',[state.formats.join(', '),state.devices.join(', '),state.notes].filter(Boolean).join('\n'));
      for (const q of retained()) {
        const a = state.answers[q.id] || {};
        const card = el(body,'article');
        el(card,'small',categoryName(q.name)+' · '+q.id.split('-').at(-1));
        el(card,'h3',q.text);
        el(card,'p',a.answer);
        el(card,'p','Data · '+a.data+'\nAvailability · '+a.availability+'\nSource or capture · '+a.source+'\nOwner · '+a.owner);
        button(card,'Edit response',()=>go('answer:'+q.id));
      }
      next.textContent = 'Done';
    }
    title.focus();
    body.scrollTop = 0;
  }
  function start(saved) {
    state = structuredClone(saved || {
      categories:[], dismissed:[], custom:{}, answers:{}, formats:[], devices:[], page:'categories'
    });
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
