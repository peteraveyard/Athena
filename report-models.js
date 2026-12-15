(() => {
  const tabs = {questions:'Business Questions', stories:'User Stories', criteria:'Acceptance Criteria', mockup:'Report Mockup', info:'Information Model', impact:'Impact Assessment'};
  const statuses = ['Already available','Needs to be captured','Partly available','Unknown'];
  const css = `
    .rm{font:15px/1.5 system-ui;color:#172239;overflow-wrap:anywhere}
    .rm *{box-sizing:border-box}
    .rm .ac-card{margin:10px 0}
    .rm .ac-card small{display:block;margin-bottom:8px}
    .rm .ac-line{display:grid;grid-template-columns:64px 1fr;margin:5px 0}
    .rm .ac-line b{color:#5638a0}
    .ac-editor{width:min(720px,94vw);max-height:90vh;border:0;border-radius:12px;padding:20px}
    .ac-editor::backdrop{background:#15223c99}
    .ac-editor fieldset{border:1px solid #dce0eb;border-radius:8px;margin-bottom:12px}
    .ac-editor label{display:block;margin:6px 0}
    .ac-editor textarea,.ac-editor input[type=text]{width:100%;padding:8px;display:block;font:inherit}
    .ac-editor input[type=checkbox]{width:auto}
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
    .rm .story-thumb{height:120px;overflow:hidden;text-align:left;background:#eff2fa;color:#182944;border:1px solid #ced6e7;cursor:pointer;width:100%}
    .rm .story-thumb span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    .rm .story-thumb strong{color:#5536a4;display:block;font-size:12px}
    .rm .story-thumb .mini{display:block;background:white;border-left:3px solid #7350bd;padding:4px 6px;margin:3px 0;font-size:11px;line-height:1.35}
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
    if (!current || !saved || saved.source!==baseline(state.requirements)) return null;
    if (saved.info && saved.info.version!==2) {
      const review={...saved.review};
      if (review.info==='Approved') delete review.info;
      return {...saved,review,info:null,approved:null};
    }
    return saved;
  }
  function progress(state,current) {
    const m=models(state,current);
    return [['Generate report mockup',!!m?.mockup || m?.review.mockup==='Not applicable'],
      ['Generate information model',!!m?.info || m?.review.info==='Not applicable'],
      ['Approve acceptance criteria',!!m?.criteria?.approved],
      ['Approve impact assessment',!!m?.approved && !!m.criteria?.approved]];
  }
  function storyLine(s) {
    return 'As the '+s.actor+', I want '+s.need.trim().replace(/[.,]$/,'')+', so that I '+s.benefit.trim().replace(/\.$/,'')+'.';
  }
  function extractModel(data,draft) {
    const stories=selections(draft);
    const invalid=()=>{throw Error('The proposed fields or story links were incomplete. Retry generation.');};
    if (!data.fields?.length || !data.outputs?.length) invalid();
    const keys=new Set();
    const fields=data.fields.map((field,i)=>{
      const name=field.name?.trim();
      if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(name) || name.length>63 ||
          /^(how|what|when|where|why|who|which|do_we|does|i_want|to_know)_/.test(name) ||
          keys.has(name) || !field.entity?.trim() || !field.definition?.trim() || !field.type?.trim()) invalid();
      keys.add(name);
      return {id:'D-'+String(i+1).padStart(3,'0'),name,type:field.type,entity:field.entity,
        definition:field.definition,stories:[],sources:field.directQuestionIds};
    });
    const outputs=stories.map(story=>{
      const o=data.outputs.find(row=>row.storyId===story.id);
      if (!o?.fields?.length || !o.fields.every(k=>keys.has(k)) || !o.calculation?.trim() || !o.label?.trim()) invalid();
      for (const f of fields) if (o.fields.includes(f.name)) f.stories.push(story.id);
      return o;
    });
    for (const f of fields) {
      if (!f.stories.length || !Array.isArray(f.sources)) invalid();
      const linked=stories.filter(s=>f.stories.includes(s.id)).flatMap(s=>s.sources);
      const evidence=draft.input.questions.filter(q=>linked.includes(q.id) && f.sources.includes(q.id));
      f.sources=evidence.map(q=>q.id);
      f.states=[...new Set(evidence.map(q=>q.availability))];
      f.availability=f.states.length===1 && statuses.includes(f.states[0]) ? f.states[0] : 'Unknown';
    }
    return {version:2,fields,outputs};
  }
  function badge(host,value) {
    return node(host,'span',value,'chip s'+statuses.indexOf(value));
  }
  function information(host,draft,model,change) {
    const frame=node(host,'div','','frame');
    const legend=node(frame,'div','','key');
    statuses.forEach(v=>badge(legend,v));
    node(frame,'p','Proposed logical fields. Availability reflects the linked answers or your corrections. Check the names and types against the source system.');
    for (const o of model.outputs) {
      const row=node(frame,'div','','maprow');
      const source=node(row,'div','','entity');
      node(source,'strong','Required fields');
      for (const f of model.fields.filter(f=>o.fields.includes(f.name))) {
        const a=node(source,'div','','attr s'+statuses.indexOf(f.availability));
        node(a,'small',f.id+' · '+f.entity);
        node(a,'code',f.name+' : '+f.type).style.cssText='display:block;font-weight:bold;margin:5px 0;font-size:15px';
        node(a,'div',f.definition);
        node(a,'span',f.availability+(f.corrected?' · Reviewed':f.states.length>1?' · Conflicting answers':!f.sources.length?' · Inferred field':''));
        if (change) {
          const details=node(a,'details');
          node(details,'summary','Evidence and availability');
          for (const q of draft.input.questions.filter(q=>f.sources.includes(q.id))) {
            node(details,'p',q.question+'\n'+q.data+' · '+q.availability);
          }
          const select=node(node(details,'label','Field availability'),'select');
          for (const value of statuses) select.add(new Option(value,value));
          select.value=f.availability;
          select.onchange=()=>change(f.id,select.value);
        }
      }
      node(row,'div','feeds','relation');
      const target=node(row,'div','','entity');
      node(target,'strong',o.storyId+' · '+o.label);
      const calc=node(target,'div','','attr');
      node(calc,'small','Proposed calculation');
      node(calc,'code',o.calculation).style.cssText='display:block;margin:6px 0;font-weight:bold';
      if (o.grouping) node(calc,'div','Group by · '+o.grouping);
      if (o.filter) node(calc,'div','Include · '+o.filter);
      if (o.assumption) node(target,'div','Check · '+o.assumption,'attr s2');
    }
  }
  const types=['Bar chart','Line chart','Pie chart','Table'];
  const palette=['#5840af','#087e81','#cb6329','#4270be','#a03a78','#6a8022'];
  function svg(parent,tag,attrs) {
    const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) n.setAttribute(key,value);
    parent.append(n);return n;
  }
  function chartIssue(type,rows) {
    if (type==='Pie chart' && (rows.some(r=>r.value<0) || !rows.some(r=>r.value>0)))
      return 'A pie chart needs non-negative values and a positive total.';
    if (type==='Line chart' && rows.length<2) return 'A line chart needs at least two points.';
    return '';
  }
  const number=v=>v.toLocaleString('en-GB',{maximumFractionDigits:2});
  function plot(card,p,type) {
    const rows=p.rows;
    const pie=type==='Pie chart';
    const graph=svg(card,'svg',{role:'img','aria-label':type+' · '+p.title,viewBox:pie?'0 0 240 240':'0 0 510 245',
      style:'display:block;width:100%;max-width:'+(pie?'230':'720')+'px;margin:14px auto'});
    if (pie) {
      const total=rows.reduce((n,r)=>n+r.value,0);
      let offset=0;
      rows.forEach((r,i)=>{
        const portion=100*r.value/total;
        if (portion>0) svg(graph,'circle',{cx:120,cy:120,r:56,fill:'none',stroke:palette[i%palette.length],
          'stroke-width':112,pathLength:100,'stroke-dasharray':portion+' '+(100-portion),
          'stroke-dashoffset':-offset,transform:'rotate(-90 120 120)'});
        offset+=portion;
      });
      rows.forEach((r,i)=>{
        const row=node(card,'div','','metric table');
        const label=node(row,'span',r.label);
        label.style.cssText='padding-left:9px;border-left:9px solid '+palette[i%palette.length];
        node(row,'b',number(r.value)+' · '+number(100*r.value/total)+'%');
      });
    } else {
      const low=Math.min(0,...rows.map(r=>r.value));
      const high=Math.max(0,...rows.map(r=>r.value));
      const y=value=>190-154*(value-low)/(high-low||1);
      const points=rows.map((r,i)=>[44+i*422/(rows.length-1),y(r.value)]);
      for(let i=0;i<=4;i++) {
        const h=36+i*38.5;
        svg(graph,'line',{x1:20,y1:h,x2:490,y2:h,stroke:'#dce2ee'});
      }
      svg(graph,'polyline',{points:points.map(pt=>pt.join(',')).join(' '),fill:'none',stroke:palette[0],'stroke-width':3});
      points.forEach(([x,y],i)=>{
        const r=rows[i];
        svg(graph,'circle',{cx:x,cy:y,r:5,fill:palette[0],stroke:'white','stroke-width':2});
        const label={'text-anchor':'middle','font-size':14,fill:'#172943',x};
        svg(graph,'text',{...label,y:y-12,'font-weight':650}).textContent=number(r.value);
        svg(graph,'text',{...label,y:219}).textContent=r.label.length>10?r.label.slice(0,9)+'…':r.label;
      });
      const values=node(card,'details');
      node(values,'summary','View values');
      rows.forEach(r=>node(values,'div',r.label+' · '+number(r.value)));
    }
  }
  function requestedType(text) {
    const matches=[...text.matchAll(/\b(bar|line|pie|table)(?:s|\s*(?:chart|graph)s?)?\b/gi)];
    if (!matches.length) return null;
    const reverse=/\b(instead of|rather than|in place of)\b/i.test(text);
    const match=reverse ? matches[0] : matches.at(-1);
    return types.find(t=>t.toLowerCase().startsWith(match[1].toLowerCase()));
  }
  function mockup(host,draft,panels,format,device) {
    const input=draft.input;
    const frame=node(host,'div','','frame');
    frame.style.maxWidth=({'Mobile phone':'390px',Tablet:'760px'})[device] || '100%';
    const header=node(frame,'div','','heading');
    node(header,'strong',input.report);
    node(header,'span',[format,device,'Illustrative data'].filter(Boolean).join(' · '));
    const dashboard=format==='Dashboard';
    const grid=node(frame,'div','',dashboard?'panels':'');
    for (const p of panels) {
      const card=node(grid,'div','','tile');
      node(card,'small',p.id+' · '+p.dimension);
      node(card,'h4',p.title+(p.unit?' ('+p.unit+')':''));
      let type=['CSV','Excel'].includes(format) ? 'Table' : p.chartType || (dashboard?'Bar chart':'Table');
      if (chartIssue(type,p.rows)) type='Table';
      if (type==='Line chart' || type==='Pie chart') {plot(card,p,type);continue;}
      const chart=type==='Bar chart';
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
    if (!fields.length) node(host,'p','Generate the information model to assess individual fields.');
    const key=node(host,'div','','key');
    if (fields.length) statuses.forEach(v=>{badge(key,v).textContent+=' · '+fields.filter(f=>f.availability===v).length;});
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
  const clauses=['given','when','then'];
  function storyCards(host,draft) {
    node(host,'h3','User Stories');
    for (const story of selections(draft)) {
      const card=node(host,'div','','tile ac-card');
      node(card,'strong',story.id+' · '+story.actor);
      node(card,'div',storyLine(story));
    }
    const p=draft.input.presentation;
    node(host,'p','Presentation · '+[...p.formats,...p.devices,p.notes].filter(Boolean).join(' · '));
  }
  function showCriteria(host,criteria,exporting=false) {
    if (exporting) node(host,'h3','Acceptance criteria');
    if (!criteria) {
      node(host,'p',exporting?'This earlier assessment does not include acceptance criteria.':'Generate criteria from the included stories or write them manually.');
      return;
    }
    node(host,'small',criteria.approved?'Approved · '+new Date(criteria.approved).toLocaleString('en-GB'):'Draft · Review the proposed outcomes before approval.');
    for (const item of criteria.items) {
      const card=node(host,'div','','tile ac-card');
      node(card,'strong',item.id+' · '+item.title);
      node(card,'small','Linked stories · '+item.storyIds.join(', '));
      for (const key of clauses) {
        const line=node(card,'div','','ac-line');
        node(line,'b',key[0].toUpperCase()+key.slice(1));
        node(line,'span',item[key]);
      }
    }
  }
  function normaliseCriteria(data,stories) {
    const ids=stories.map(s=>s.id);
    if (!data.goal || !Array.isArray(data.scenarios) || data.scenarios.length>3)
      throw Error('Athena could not prepare valid acceptance criteria. Please retry.');
    return [data.goal,...data.scenarios].map((row,i)=>{
      const storyIds=i?[...new Set(row.storyIds || [])]:ids;
      if (!storyIds.length || storyIds.some(id=>!ids.includes(id)) ||
          (i && !row.title?.trim()) || clauses.some(k=>typeof row[k]!=='string'||!row[k].trim())) {
        throw Error('A criterion is incomplete or refers to an unknown story. Please retry.');
      }
      return {id:'AC-00'+(i+1),title:i?row.title.trim():'Use case goal',storyIds,
        ...Object.fromEntries(clauses.map(k=>[k,row[k].trim()]))};
    });
  }
  function editCriteria(criteria,stories,commit) {
    const editor=node(document.body,'dialog','','rm ac-editor');
    editor.setAttribute('aria-label','Edit acceptance criteria');
    editor.onclose=()=>editor.remove();
    const form=node(editor,'form');
    node(form,'h2','Edit acceptance criteria');
    const rows=node(form,'div');
    const warning=node(form,'p');
    warning.setAttribute('role','alert');
    const buttons=node(form,'div','','actionrow');
    const add=action(buttons,'Add scenario',()=>append({title:'',storyIds:[],given:'',when:'',then:''},false));
    action(buttons,'Cancel',()=>editor.close());
    node(buttons,'button','Save criteria','primary').type='submit';
    function append(item,goal) {
      const group=node(rows,'fieldset');
      node(group,'legend',goal?'Use case goal':'Scenario');
      if (!goal) {
        const title=node(node(group,'label','Scenario title'),'input');
        title.type='text';title.value=item.title;title.required=true;
        for (const s of stories) {
          const label=node(group,'label');
          const box=node(label,'input');
          box.type='checkbox';box.value=s.id;box.checked=item.storyIds.includes(s.id);
          label.append(' '+s.id+' · '+s.need);
        }
      }
      for (const k of clauses) {
        const field=node(node(group,'label',k[0].toUpperCase()+k.slice(1)),'textarea');
        field.name=k;field.required=true;field.value=item[k];field.rows=2;
      }
      if (!goal) action(group,'Remove scenario',()=>{group.remove();add.disabled=false;});
      add.disabled=rows.children.length>=4;
    }
    (criteria?.items || [{given:'',when:'',then:''}]).forEach((item,i)=>append(item,!i));
    form.onsubmit=e=>{
      e.preventDefault();
      const [goal,...scenarios]=[...rows.children].map(group=>({
        title:group.querySelector('input[type=text]')?.value,
        storyIds:[...group.querySelectorAll('input:checked')].map(box=>box.value),
        ...Object.fromEntries([...group.querySelectorAll('textarea')].map(box=>[box.name,box.value.trim()]))
      }));
      try {
        const items=normaliseCriteria({goal,scenarios},stories);
        if (JSON.stringify(items)===JSON.stringify(criteria?.items) || commit({criteria:{items}})) editor.close();
      } catch {warning.textContent='Complete each clause and link each scenario to at least one story.';}
    };
    editor.showModal();
  }
  function acceptance(panel,draft,m,commit,code) {
    const stories=selections(draft);
    showCriteria(panel,m.criteria);
    const feedback=node(panel,'p');
    feedback.setAttribute('role','status');
    const controls=node(panel,'div','','actionrow');
    const generate=action(controls,m.criteria?'Regenerate acceptance criteria':'Generate acceptance criteria',async()=>{
      if (!code()) {feedback.textContent='Enter your AI access code in Project settings or write the criteria manually.';return;}
      if (m.criteria && !confirm('Replace the current criteria with a new draft for review?')) return;
      generate.disabled=true;
      feedback.textContent='Drafting the goal and priority scenarios…';
      try {
        const response=await fetch('/api/diagnostic',{method:'POST',headers:{'Content-Type':'application/json','X-Athena-Access-Code':code()},
          body:JSON.stringify({phase:draft.input.functional?'story-criteria':'report-criteria',message:draft.input.functional?'Draft functional acceptance criteria.':'Draft reporting acceptance criteria.',context:{
            ...draft.input,questions:draft.input.questions.filter(q=>stories.some(s=>s.sources.includes(q.id))),stories,
            proposedOutputs:m.review.info==='Not applicable'?[]:m.info?.outputs || []
          }})});
        const data=await response.json();
        if (!panel.isConnected) return;
        if (!response.ok) throw Error(data.error || 'Could not generate acceptance criteria.');
        commit({criteria:{items:normaliseCriteria(data,stories)}});
      } catch(e) {feedback.textContent=e.message;}
      finally {generate.disabled=false;}
    },!m.criteria);
    action(controls,m.criteria?'Edit criteria':'Write criteria manually',()=>editCriteria(m.criteria,stories,commit));
    if (m.criteria && !m.criteria.approved)
      action(controls,'Approve acceptance criteria',()=>commit({criteria:{...m.criteria,approved:new Date().toISOString()}}),true);
  }
  function exportReport(ctx,draft,m) {
    const files=new Map();
    const report=document.createElement('main');
    report.className='rm';
    node(report,'h1',ctx.name);
    node(report,'p',[ctx.capability,'Revision '+draft.approval.revision,'Impact assessment approved '+m.approved].filter(Boolean).join(' · '));
    node(report,'p',draft.input.purpose+' · '+draft.input.decisions);
    storyCards(report,draft);
    showCriteria(report,m.criteria,true);
    node(report,'h3','Business rules');
    for (const s of selections(draft)) {
      for (const r of s.rules) if (r.answer?.trim()) node(report,'p',s.id+' · '+r.question+' '+r.answer);
    }
    const p=draft.input.presentation;

    assessment(report,draft,m.info?.fields || []);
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
    if(!window.athenaWorkflow.recordExport(ctx.id,selections(draft).map(s=>s.id),'Impact ZIP'))
      alert('ZIP downloaded but handover status could not be saved.');
  }
  function mount({host,state,context,save,render,current,open,code}) {
    const draft=current ? state.requirements : null;
    const saved=models(state,current);
    const view=state.modelView;
    window.reportModels.command=null;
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
      if (save()) {render();return true;}
      else {state.reportModels=previous;message.textContent='Unable to save. Please retry.';}
    }
    const presentation=draft.input.presentation;
    node(panel,'p',[stories.length+' included '+(stories.length===1?'story':'stories'),draft.approval?'Revision '+draft.approval.revision:'Draft',...presentation.formats,...presentation.devices].join(' · '));
    if (!saved && state.reportModels) node(panel,'p','A previous version exists. The current stories need a fresh model review.');
    function setModel(data) {
      const review={...m.review};
      delete review[view];
      return commit({[view]:data,review});
    }
    if (view==='criteria') {
      acceptance(panel,draft,m,commit,code);
      action(panel,'Back to impact assessment',()=>visit('impact'));
    } else if (view==='info') {
      const legacy=Array.isArray(state.reportModels?.info);
      const generate=action(panel,m.info || legacy?'Regenerate information model':'Generate information model',async()=>{
        if (!code()) {message.textContent='Enter the AI access code in Project settings first.';return;}
        if (m.info?.fields.some(f=>f.corrected) && !confirm('Regenerating replaces your field availability corrections. Continue?')) return;
        generate.disabled=true;
        message.textContent='Deriving source fields and report calculations…';
        try {
          const response=await fetch('/api/diagnostic',{method:'POST',headers:{'Content-Type':'application/json','X-Athena-Access-Code':code()},
            body:JSON.stringify({phase:'report-fields',message:'Propose logical fields and report calculations.',
              context:{...draft.input,stories,questions:draft.input.questions.filter(q=>stories.some(s=>s.sources.includes(q.id)))}})});
          const data=await response.json();
          if (!panel.isConnected) return;
          if (!response.ok) throw Error(data.error || 'Information model generation failed.');
          setModel(extractModel(data,draft));
        } catch (error) {message.textContent=error.message;}
        finally {generate.disabled=false;}
      },true);
      if (m.info) information(panel,draft,m.info,(id,value)=>{
        const updated=structuredClone(m.info);
        Object.assign(updated.fields.find(f=>f.id===id),{availability:value,corrected:true});
        setModel(updated);
      });
      else node(panel,'p',legacy?'Regenerate to replace the earlier question-based model with proposed fields and calculations.':'Derive typed source fields, grouping and calculations from the included User Stories.');
    } else if (view==='mockup') {
      const controls=node(panel,'div','','actionrow');
      const input=document.getElementById('diagnostic-message');
      const feedback=document.getElementById('view-answer');
      let requested=null, requestedIds=[];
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
          const updated=panels.map(p=>{
            const type=(requested && (!requestedIds.length || requestedIds.includes(p.id)) ? requested : null) || m.mockup?.find(old=>old.id===p.id)?.chartType;
            return type && !chartIssue(type,p.rows) ? {...p,chartType:type} : p;
          });
          if (setModel(updated) && requested) {
            input.value='';
            feedback.textContent=updated.some(p=>(!requestedIds.length || requestedIds.includes(p.id)) && p.chartType!==requested)?'Some values could not be plotted in that format.':'Mockup generated.';
          }
        } catch (error) {message.textContent=error.message;}
        finally {generate.disabled=false;}
      },true);
      let target,format,device;
      function applyChart(type,ids) {
        if (generate.disabled || !panel.isConnected) return false;
        if (ids.some(id=>!stories.some(s=>s.id===id))) {
          feedback.textContent='That story ID is not in this report.';return false;
        }
        if (!m.mockup) {
          if (!code()) {feedback.textContent='Enter the AI access code in Project settings first.';return false;}
          requestedIds=ids;requested=type;generate.click();return false;
        }
        if (['CSV','Excel'].includes(format.value) && type!=='Table') {
          feedback.textContent='This export preview uses a table. Choose a dashboard or PDF format for charts.';return false;
        }
        const chosen=p=>!ids.length || ids.includes(p.id);
        const error=m.mockup.filter(chosen).map(p=>chartIssue(type,p.rows)).find(Boolean);
        if (error) {feedback.textContent=error;return false;}
        const changed=m.mockup.map(p=>chosen(p)?{...p,chartType:type}:p);
        if (JSON.stringify(changed)===JSON.stringify(m.mockup)) {
          feedback.textContent='Already displayed in that format.';return true;
        }
        state.previewFormat=format.value;state.previewDevice=device.value;
        if (!setModel(changed)) return false;
        feedback.textContent=type+' saved. The figures are unchanged.';
        return true;
      }
      window.reportModels.command=text=>{
        const type=requestedType(text);
        if (!type || /^(what|why|which|how|when|explain|should)\b/i.test(text)) return false;
        const ids=(text.match(/\b(?:RR|US)-\d+\b/gi)||[]).map(id=>id.toUpperCase());
        if (applyChart(type,ids)) input.value='';
        return true;
      };
      if (m.mockup) {
        function chooser(label,values) {
          const box=node(node(controls,'label',label),'select');
          values.forEach(v=>box.add(new Option(v,v)));
          return box;
        }
        format=chooser('Format',presentation.formats);
        device=chooser('Device',presentation.devices);
        if (presentation.formats.includes(state.previewFormat)) format.value=state.previewFormat;
        if (presentation.devices.includes(state.previewDevice)) device.value=state.previewDevice;
        if (m.mockup.length>1) target=chooser('Panel',['All panels',...m.mockup.map(p=>p.id)]);
        const chart=chooser('Chart type',['Mixed',...types]);
        chart.options[0].disabled=true;
        function reflectType() {
          const table=['CSV','Excel'].includes(format.value);
          const chosen=m.mockup.filter(p=>!target?.selectedIndex || target.value===p.id);
          const values=new Set(chosen.map(p=>p.chartType || (format.value==='Dashboard'?'Bar chart':'Table')));
          chart.value=table?'Table':values.size===1?[...values][0]:'Mixed';
          chart.disabled=table;
        }
        chart.onchange=()=>{if(!applyChart(chart.value,target?.selectedIndex?[target.value]:[])) reflectType();};
        if(target) target.onchange=reflectType;
        const preview=node(panel,'div');
        function draw() {reflectType();preview.replaceChildren();mockup(preview,draft,m.mockup,format.value,device.value);}
        format.onchange=device.onchange=draw;draw();
      } else node(panel,'p','Generate an illustrative panel for each included story. Sample values are fictional.');
    } else {
      if (!draft.approval) {
        node(panel,'p','Finalise the User Stories before approving this assessment.');
        action(panel,'Review User Stories',()=>visit('stories'));
      }
      if (presentation.notes) node(panel,'p','Presentation · '+presentation.notes);
      assessment(panel,draft,m.info?.fields || []);
      node(panel,'h3','Review models');
      const storyRow=node(panel,'div','','tile review');
      const preview=action(storyRow,'',()=>visit('stories'));
      preview.className='story-thumb';
      preview.setAttribute('aria-label','Open User Stories preview');
      for (const s of stories.slice(0,2)) {
        const mini=node(preview,'span','','mini');
        node(mini,'strong',s.id+' · '+s.actor);
        if (stories.length===1) {
          node(mini,'span','As the '+s.actor);
          node(mini,'span','I want '+s.need);
          node(mini,'span','So that I '+s.benefit);
        } else node(mini,'span','I want '+s.need);
      }
      const storyLink=node(storyRow,'div');
      action(storyLink,'User Stories',()=>visit('stories'));
      const approval=draft.approval;
      node(storyLink,'p',stories.length+(stories.length===1?' story':' stories')+' · '+
        (approval ? (approval.scope==='stories-only'?'Finalised':'Approved')+' · Revision '+approval.revision : 'Draft'));

      const criteriaRow=node(panel,'div','','tile review');
      const openCriteria=()=>visit('criteria');
      const thumb=action(criteriaRow,'',openCriteria);
      thumb.className='story-thumb';
      thumb.setAttribute('aria-label','Open Acceptance Criteria preview');
      const goal=m.criteria?.items[0];
      const mini=node(thumb,'span','','mini');
      node(mini,'strong',goal ? goal.id+' · '+goal.title : 'Acceptance Criteria');
      if (goal) {
        for (const key of clauses) node(mini,'span',key[0].toUpperCase()+key.slice(1)+' '+goal[key]);
      } else node(mini,'span','Create criteria');
      const criteriaLink=node(criteriaRow,'div');
      action(criteriaLink,tabs.criteria,openCriteria);
      const count=m.criteria?.items.length || 0;
      node(criteriaLink,'p',count ? count+(count===1?' criterion':' criteria')+' · '+
        (m.criteria.approved?'Approved':'Draft') : 'Not started');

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
      if (m.approved && ready && !m.criteria) {
        node(panel,'p','The previous assessment predates acceptance criteria. Adding them will reopen assessment approval and keep your model decisions.');
        action(panel,'Export previous assessment',()=>exportReport(context,draft,m));
      }
      if (m.approved && ready && m.criteria?.approved) {
        node(panel,'p','Impact assessment approved · '+new Date(m.approved).toLocaleString('en-GB'));
        action(panel,'Export impact assessment',()=>exportReport(context,draft,m),true);
      } else {
        if (!m.criteria?.approved) node(panel,'p','Review and approve the acceptance criteria to include them in this assessment.');
        if (!ready) node(panel,'p','Approve each required model or mark it Not applicable.');
        action(panel,'Approve impact assessment',()=>commit({approved:new Date().toISOString()}),true).disabled=!ready || !m.criteria?.approved;
      }
      action(panel,'Export work tickets',()=>window.workTickets({
        id:context.id,name:context.name,capability:context.capability,
        approved:!!(ready && m.approved && m.criteria?.approved),
        revision:draft.approval?.revision, presentation, questions:draft.input.questions,
        stories:stories.map(s=>({...s,line:storyLine(s)})),
        criteria:m.criteria?.items, fields:m.review.info==='Approved' ? m.info?.fields : []
      }));
    }
    return true;
  }
  window.reportModels={mount,progress,acceptance};
})();
