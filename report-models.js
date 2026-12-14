(() => {
  const tabs = {questions:'Business Questions', stories:'User Stories', mockup:'Report Mockup', info:'Information Model', impact:'Impact Assessment'};
  const statuses = ['Already available','Needs to be captured','Partly available','Unknown'];
  const css = `
    .rm{font:15px/1.5 system-ui;color:#172239;overflow-wrap:anywhere}
    .rm *{box-sizing:border-box}
    .rm .frame{padding:20px;background:#f2f5fa;border:1px solid #d8dfed;border-radius:12px;margin:12px 0}
    .rm .heading{background:#172943;color:white;padding:18px;border-radius:9px}
    .rm .heading strong{display:block;font-size:21px}
    .rm .panels{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:14px;margin-top:14px}
    .rm .tile{background:white;border:1px solid #d9e1ef;padding:16px;border-radius:10px;min-width:0}
    .rm .tile h4{margin:5px 0 12px;font-size:17px}
    .rm .metric{display:grid;grid-template-columns:1fr 1.4fr 1fr;gap:10px;align-items:center;margin:9px 0;font-size:14px}
    .rm .metric b{text-align:right;font-variant-numeric:tabular-nums}
    .rm .track{background:#eff1fa;border-radius:4px}
    .rm .track span{display:block;height:12px;border-radius:4px;background:#6850bb}
    .rm .metric.table{grid-template-columns:1fr 1fr;border-bottom:1px solid #d9e1ef}
    .rm .key{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
    .rm .chip{font-size:13px;font-weight:650;padding:4px 9px;border-radius:6px;display:inline-block}
    .rm .s0{background:#dcf5e6;color:#145637}.rm .s1{background:#ffe3d8;color:#933213}
    .rm .s2{background:#fff0bf;color:#684709}.rm .s3{background:#e4e8f0;color:#35445e}
    .rm .maprow{display:grid;grid-template-columns:minmax(0,1fr) 96px minmax(0,1fr);align-items:center;margin:16px 0}
    .rm .relation{color:#4e5f7b;text-align:center;font-size:13px}
    .rm .relation:after{content:'';display:block;height:2px;background:#64738b;margin:4px 0}
    .rm .entity{border:1px solid #8698b4;border-radius:7px;background:white;overflow:hidden}
    .rm .entity>strong{display:block;padding:9px 12px;background:#e3eaf5}
    .rm .attr{padding:10px 12px;border-top:1px solid #c8d4e5}
    .rm .attr span{display:block;font-size:13px;margin-top:4px}
    .rm .snippet{height:120px;overflow:hidden;pointer-events:none}
    .rm .snippet>div{width:660px;transform:scale(.27);transform-origin:top left}
    .rm .actionrow{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:12px 0}
    .rm .review{display:grid;grid-template-columns:180px 1fr;align-items:center;gap:16px;margin-bottom:10px}
    .rm summary{cursor:pointer}
    @media(max-width:760px){.rm .review,.rm .maprow{grid-template-columns:1fr}.rm .relation:after{display:none}}
  `;
  function node(parent,tag,text='',cls='') {
    const n=document.createElement(tag);
    n.textContent=text;n.className=cls;parent.append(n);return n;
  }
  node(document.head,'style',css);
  function action(parent,label,handler,primary=false) {
    const b=node(parent,'button',label,primary?'primary':'');
    b.type='button';b.onclick=handler;return b;
  }
  function selections(draft) {return draft.stories.filter(s=>s.include);}
  function baseline(draft) {
    return JSON.stringify([draft.input,selections(draft),draft.approval||null]);
  }
  function models(state,current) {
    const saved=state.reportModels;
    return current && saved && saved.source===baseline(state.requirements) ? saved : null;
  }
  function progress(state,current) {
    const m=models(state,current);
    return [['Generate report mockup',!!m?.mockup || m?.review.mockup==='Not applicable'],
      ['Generate information model',!!m?.info || m?.review.info==='Not applicable'],
      ['Approve impact assessment',!!m?.approved]];
  }
  function storyLine(s) {
    return 'As the '+s.actor+', I want '+s.need.trim().replace(/[.,]$/,'')+', so that I '+s.benefit.trim().replace(/\.$/,'')+'.';
  }
  // Availability is stakeholder evidence. A story without a question has no verified input.
  function inputs(draft) {
    const fields=new Map();
    for (const s of selections(draft)) {
      const qs=draft.input.questions.filter(q=>s.sources.includes(q.id));
      for (const q of qs.length ? qs : [null]) {
        const data=q?.data?.trim();
        const key=data ? data.toLowerCase().replace(/\s+/g,' ') : 'unmapped:'+s.id;
        if (!fields.has(key)) fields.set(key,{name:data || 'Input data to identify',stories:[],sources:[],states:[]});
        const field=fields.get(key);
        if (!field.stories.includes(s.id)) field.stories.push(s.id);
        if (q && !field.sources.includes(q.id)) field.sources.push(q.id);
        const value=data && statuses.includes(q.availability) ? q.availability : 'Unknown';
        if (!field.states.includes(value)) field.states.push(value);
      }
    }
    return [...fields.values()].map((f,i)=>({...f,id:'D-'+String(i+1).padStart(3,'0'),
      availability:f.states.length===1 ? f.states[0] : 'Unknown'}));
  }
  function badge(host,value) {
    return node(host,'span',value,'chip s'+statuses.indexOf(value));
  }
  function information(host,draft,fields) {
    const frame=node(host,'div','','frame');
    const legend=node(frame,'div','','key');
    statuses.forEach(v=>badge(legend,v));
    node(frame,'p','Availability comes from the business question catalogue. Unlinked inputs and conflicting answers need confirmation.');
    for (const f of fields) {
      const row=node(frame,'div','','maprow');
      const source=node(row,'div','','entity');
      node(source,'strong',f.id+' · Required data');
      const a=node(source,'div',f.name,'attr s'+statuses.indexOf(f.availability));
      node(a,'span',f.availability+(f.states.length>1?' · Conflicting answers':''));
      for (const q of draft.input.questions.filter(q=>f.sources.includes(q.id))) {
        node(source,'div',q.question+' · '+q.availability,'attr');
      }
      node(row,'div','feeds','relation');
      const target=node(row,'div','','entity');
      node(target,'strong',draft.input.report+' · Report outputs');
      for (const story of selections(draft).filter(s=>f.stories.includes(s.id))) {
        node(target,'div',story.id+' · '+story.need,'attr');
      }
    }
  }
  function mockup(host,draft,panels,format,device) {
    const input=draft.input;
    const frame=node(host,'div','','frame');
    frame.style.maxWidth=({'Mobile phone':'390px',Tablet:'760px'})[device] || '100%';
    const header=node(frame,'div','','heading');
    node(header,'strong',input.report);
    node(header,'span',[format,device,'Illustrative data'].filter(Boolean).join(' · '));
    const chart=format==='Dashboard';
    const grid=node(frame,'div','',chart?'panels':'');
    for (const p of panels) {
      const card=node(grid,'div','','tile');
      node(card,'small',p.id+' · '+p.dimension);
      node(card,'h4',p.title+(p.unit?' ('+p.unit+')':''));
      const max=Math.max(1,...p.rows.map(x=>Math.abs(x.value)));
      for (const r of p.rows) {
        const row=node(card,'div','',chart?'metric':'metric table');
        node(row,'span',r.label);
        if (chart) {
          const bar=node(node(row,'div','','track'),'span');
          bar.style.width=100*Math.abs(r.value)/max+'%';
          if (r.value<0) bar.style.background='#cc5324';
        }
        node(row,'b',r.value.toLocaleString('en-GB',{maximumFractionDigits:2}));
      }
    }
  }
  function gaps(draft) {
    return selections(draft).flatMap(s=>[
      ...(s.inference && !s.confirmed ? [s.id+' · Check assumption · '+s.inference] : []),
      ...s.rules.filter(r=>!r.answer?.trim()).map(r=>s.id+' · '+r.question)
    ]);
  }
  function assessment(host,draft,fields) {
    node(host,'h3','Data capture and availability');
    const key=node(host,'div','','key');
    statuses.forEach(v=>{badge(key,v).textContent+=' · '+fields.filter(f=>f.availability===v).length;});
    for (const f of fields.filter(f=>f.availability!==statuses[0])) {
      const row=node(host,'div','','actionrow');
      badge(row,f.availability);
      node(row,'span',f.name+' · '+f.stories.join(', '));
    }
    const questions=gaps(draft);
    if (questions.length) {
      const group=node(host,'details');
      node(group,'summary','Deferred questions and assumptions ('+questions.length+')');
      questions.forEach(q=>node(group,'p',q));
    }
  }
  function exportReport(ctx,draft,m) {
    const files=new Map();
    const report=document.createElement('main');
    report.className='rm';
    node(report,'h1',ctx.name);
    node(report,'p',[ctx.capability,'Revision '+draft.approval.revision,'Impact assessment approved '+m.approved].filter(Boolean).join(' · '));
    node(report,'p',draft.input.purpose+' · '+draft.input.decisions);
    for (const s of selections(draft)) {
      node(report,'h3',s.id);node(report,'p',storyLine(s));
      for (const r of s.rules) if (r.answer?.trim()) node(report,'p',r.question+' '+r.answer);
    }
    const p=draft.input.presentation;
    node(report,'p',[...p.formats,...p.devices,p.notes].filter(Boolean).join(' · '));
    assessment(report,draft,inputs(draft));
    for (const k of ['mockup','info']) {
      node(report,'h2',tabs[k]+' · '+m.review[k]);
      if (m.review[k]!=='Approved') continue;
      if (k==='info') information(report,draft,m.info);
      else for (const f of p.formats) mockup(report,draft,m.mockup,f,p.devices[0]);
    }
    files.set('impact-assessment.html','<!doctype html><html lang="en"><meta charset="utf-8"><title>Reporting impact assessment</title><style>'+css+'</style>'+report.outerHTML+'</html>');
    const {source,...models}=m;
    files.set('report.json',JSON.stringify({useCase:ctx.name,id:ctx.id,capability:ctx.capability,requirements:draft,models},null,2));
    window.athenaHandover.downloadFiles(ctx.name,files);
  }
  function mount({host,state,context,save,render,current,open,code}) {
    const draft=current ? state.requirements : null;
    const saved=models(state,current);
    const view=state.modelView;
    const active=view || (['stories','rules','approval'].includes(state.page)?'stories':'questions');
    const nav=document.createElement('nav');
    nav.className='related-model-links';
    nav.setAttribute('aria-label','Reporting models');
    if (host.previousElementSibling?.classList.contains('related-model-links')) host.previousElementSibling.remove();
    host.before(nav);
    function visit(key) {
      if (key==='questions') {
        if (state.requirements) open('summary');
        else open(state.page || 'context');
        return;
      }
      if (key==='stories' && draft) {open(draft.approval?'approval':'stories');return;}
      state.modelView=key;
      if (save()) render();
    }
    for (const [key,label] of Object.entries(tabs)) {
      const b=action(nav,label,()=>visit(key));
      if (key===active) b.setAttribute('aria-current','page');
    }
    if (!view) return false;
    host.replaceChildren();
    const panel=node(host,'section','','rm');
    node(panel,'h2',tabs[view]);
    const message=node(panel,'p');
    message.setAttribute('role','status');
    const pending=context.pendingStories;
    const stories=draft ? selections(draft) : pending;
    if (view==='stories' || !draft || !stories.length) {
      for (const s of stories) node(panel,'article',s.id+' · '+storyLine(s));
      node(panel,'p',state.requirements && !current ? 'The catalogue has changed. Review the updated requirements before generating models.' :
        'Complete the business question catalogue and generate User Stories to establish the data and presentation requirements.');
      action(panel,'Open business questions',()=>visit('questions'),true);
      return true;
    }
    const m=saved || {source:baseline(draft),review:{}};
    function commit(changes) {
      const previous=state.reportModels;
      state.reportModels={...m,approved:null,...changes};
      if (save()) render();
      else {state.reportModels=previous;message.textContent='Unable to save. Please retry.';}
    }
    const presentation=draft.input.presentation;
    node(panel,'p',[stories.length+' included '+(stories.length===1?'story':'stories'),draft.approval?'Revision '+draft.approval.revision:'Draft',...presentation.formats,...presentation.devices].join(' · '));
    if (!saved && state.reportModels) node(panel,'p','A previous version exists. The current stories need a fresh model review.');
    function setModel(data) {
      const review={...m.review};
      delete review[view];
      commit({[view]:data,review});
    }
    if (view==='info') {
      action(panel,m.info?'Regenerate information model':'Generate information model',()=>setModel(inputs(draft)),true);
      if (m.info) information(panel,draft,m.info);
      else node(panel,'p','Map each required input to the stories that use it and highlight gaps in data capture.');
    } else if (view==='mockup') {
      const controls=node(panel,'div','','actionrow');
      const generate=action(controls,m.mockup?'Regenerate report mockup':'Generate report mockup',async()=>{
        if (!code()) {message.textContent='Enter the AI access code in Project settings first.';return;}
        generate.disabled=true;
        message.textContent='Preparing an illustrative report from your stories…';
        try {
          const response=await fetch('/api/diagnostic',{method:'POST',headers:{'Content-Type':'application/json','X-Athena-Access-Code':code()},
            body:JSON.stringify({phase:'report-layout',message:'Design the report.',context:{...draft.input,stories}})});
          const data=await response.json();
          if (!panel.isConnected) return;
          if (!response.ok) throw Error(data.error || 'Mockup generation failed.');
          const panels=stories.map(s=>data.panels?.find(p=>p.id===s.id));
          if (!panels.every(p=>p?.title && p.rows?.length && p.rows.every(row=>Number.isFinite(row.value)))) {
            throw Error('Athena could not illustrate every story. Please retry.');
          }
          setModel(panels);
        } catch (error) {message.textContent=error.message;}
        finally {generate.disabled=false;}
      },true);
      if (m.mockup) {
        function chooser(label,values) {
          const box=node(node(controls,'label',label),'select');
          values.forEach(v=>box.add(new Option(v,v)));
          return box;
        }
        const format=chooser('Format',presentation.formats);
        const device=chooser('Device',presentation.devices);
        const preview=node(panel,'div');
        function draw() {preview.replaceChildren();mockup(preview,draft,m.mockup,format.value,device.value);}
        format.onchange=device.onchange=draw;draw();
      } else node(panel,'p','Generate an illustrative panel for each included story. Sample values are fictional.');
    } else {
      if (!draft.approval) {
        node(panel,'p','Finalise the User Stories before approving this assessment.');
        action(panel,'Review User Stories',()=>visit('stories'));
      }
      const details=node(panel,'details');
      node(details,'summary','User Stories and presentation requirements');
      stories.forEach(s=>node(details,'p',s.id+' · '+storyLine(s)));
      node(details,'p',[...presentation.formats,...presentation.devices,presentation.notes].filter(Boolean).join(' · '));
      assessment(panel,draft,inputs(draft));
      node(panel,'h3','Review models');
      for (const key of ['mockup','info']) {
        const row=node(panel,'div','','tile review');
        const thumb=node(row,'div','','snippet');
        thumb.setAttribute('aria-hidden','true');
        const inner=node(thumb,'div');
        if (!m[key]) node(thumb,'span','No model yet');
        else if (key==='info') information(inner,draft,m.info);
        else mockup(inner,draft,m.mockup,presentation.formats[0],presentation.devices[0]);
        const right=node(row,'div');
        action(right,tabs[key],()=>visit(key));
        const options=node(right,'div','','actionrow');
        for (const label of ['Approved','Not applicable']) {
          const wrapper=node(options,'label');
          const radio=node(wrapper,'input');
          radio.type='radio';radio.name='review-'+key;radio.checked=m.review[key]===label;
          radio.disabled=label==='Approved' && !m[key];
          radio.onchange=()=>commit({review:{...m.review,[key]:label}});
          wrapper.append(' '+label);
        }
      }
      const ready=draft.approval && ['mockup','info'].every(k=>m.review[k]==='Not applicable'||(m.review[k]==='Approved'&&m[k]));
      if (m.approved && ready) {
        node(panel,'p','Impact assessment approved · '+new Date(m.approved).toLocaleString('en-GB'));
        action(panel,'Export impact assessment',()=>exportReport(context,draft,m),true);
      } else {
        if (!ready) node(panel,'p','Approve each required model or mark it Not applicable.');
        action(panel,'Approve impact assessment',()=>commit({approved:new Date().toISOString()}),true).disabled=!ready;
      }
    }
    return true;
  }
  window.reportModels={mount,progress};
})();
