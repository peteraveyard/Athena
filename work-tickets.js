(() => {
  'use strict';
  function section(title, lines) {
    return lines.length ? title+'\n'+lines.join('\n') : '';
  }
  function describe(data,s) {
    const shared = data.presentation ? '' : ' (use case)';
    const rules = data.rules?.map(r=>r.scenarioId+' · '+r.statement) ||
      (s.rules || []).filter(r=>r.answer?.trim()).map(r=>r.question+' '+r.answer);
    const criteria = (data.criteria || []).filter(c=>!c.storyIds || c.storyIds.includes(s.id))
      .map(c=>[c.id || c.scenarioId,c.title].filter(Boolean).join(' · ')+
        '\nGiven '+c.given+'\nWhen '+c.when+'\nThen '+c.then);
    const fields = (data.fields || []).filter(f=>f.stories?.includes(s.id))
      .map(f=>f.name+' · '+f.type+' · '+f.availability);
    const questions = (data.questions || []).filter(q=>s.sources?.includes(q.id))
      .map(q=>q.id+' · '+q.question+'\n'+q.data+' · '+q.availability);
    const p = data.presentation;
    return [s.line || ('As the '+s.actor+', I want '+s.need+', so that I '+s.benefit),
      section('Review questions and decisions',(data.questionsForReview || []).filter(q=>q.storyId===s.id).map(q=>q.question+' — '+(q.answer || (q.deferred?'Deferred':'Open')))),
      section('Acceptance criteria'+shared,criteria),section('Business rules'+shared,rules),
      section('Deferred questions',(s.rules || []).filter(r=>!r.answer?.trim()).map(r=>r.question)),
      section('Non-functional requirements',data.nfr?[data.nfr]:[]),section('Data fields',fields),section('Source questions',questions),
      p && section('Presentation',[...p.formats,...p.devices,p.notes].filter(Boolean))
    ].filter(Boolean).join('\n\n');
  }
  function csv(rows) {
    return '\uFEFF'+rows.map(row=>row.map(v=>{
      const text=String(v).replace(/\r\n?|\n/g,'\r\n');
      if (/^\s*[=+@-]/.test(text)) throw Error('Remove the leading formula character from the summary or issue type.');
      return '"'+text.replaceAll('"','""')+'"';
    }).join(',')).join('\r\n')+'\r\n';
  }
  function add(parent,tag,text='',cls='') {
    const el=document.createElement(tag);
    el.textContent=text;
    el.className=cls;
    parent.append(el);
    return el;
  }
  function field(parent,label,value,area=false) {
    const box=add(parent,'label',label);
    const input=add(box,area?'textarea':'input');
    input.value=value;
    return input;
  }
  window.workTickets = data=>{
    const project=activeProject().id;
    const slot='case-'+data.id;
    const history=diagnosticState.jiraTickets?.[slot] || {};
    const dialog=add(document.body,'dialog');
    dialog.id='jira-export';
    dialog.setAttribute('aria-label','Export work tickets');
    dialog.onclose=()=>dialog.remove();
    add(dialog,'style',`
      #jira-export{width:min(780px,96vw);max-height:90vh;padding:24px;border:0;border-radius:16px;color:#172239}
      #jira-export::backdrop{background:#17223999}
      #jira-export article{padding:16px;background:#f1f3f9;border-radius:12px;margin:14px 0}
      #jira-export label{display:block;font-size:14px;font-weight:600;margin:8px 0}
      #jira-export input:not([type=checkbox]),#jira-export textarea{display:block;width:100%;background:white;color:inherit;border:1px solid #bbc4d5;border-radius:7px;padding:9px;margin-top:4px;font:14px system-ui}
      #jira-export textarea{height:200px;resize:vertical}
      #jira-export summary{cursor:pointer;font-weight:600}
      #jira-export footer{position:sticky;bottom:-24px;background:white;padding:12px 0;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
      #jira-export output{width:100%;font-size:14px;font-weight:600}
      #jira-export small{overflow-wrap:anywhere}
    `);
    add(dialog,'h2','Export work tickets · Jira CSV');
    add(dialog,'p',[data.capability,data.name,data.approved?'Approved assessment':'Draft assessment'].filter(Boolean).join(' › '));
    add(dialog,'p','One ticket per selection. Edits apply to this export only. Linked tickets are excluded. After importing, enter the Jira keys here and save the links.');
    const help=add(dialog,'details');
    add(help,'summary','How to import into Jira');
    add(help,'p','Choose the destination project in Jira’s CSV importer. Map Summary, Description, Issue Type and Labels to their corresponding fields. Check that your project accepts the issue type and supply any required defaults. Validate before importing. The label identifies the Athena source. Importing the same file twice can create duplicates.');
    add(help,'p','This file creates tickets only. Use the impact assessment ZIP for diagrams. No credentials or connection to Jira are required by Athena.');
    const type=field(dialog,'Jira issue type','Story');
    const stories=data.stories.length ? data.stories : [{id:'UC',need:data.name,line:data.brief || data.name}];
    if (!data.stories.length) {
      type.value='Task';
      add(dialog,'p','No User Stories recorded. Review this single use case task or add stories in Athena first.');
    } else if (!data.presentation) add(dialog,'p','Rules and criteria are shared across this use case. Remove any that do not apply to each ticket.');
    const rows=stories.map(s=>{
      const ref='athena-'+[project,data.id,s.id].map(encodeURIComponent).join('_');
      const source=[data.capability,data.name,s.id].filter(Boolean).join(' › ')+(data.revision?' · Revision '+data.revision:'')+
        (data.approved?' · Approved assessment':' · Draft assessment');
      const body=describe(data,s);
      const summary=(s.need || data.name).trim().replace(/\s+/g,' ');
      const baseline=JSON.stringify([source,summary,body]);
      const old=history[s.id] || {};
      const card=add(dialog,'article');
      const label=add(card,'label');
      const select=add(label,'input');
      select.type='checkbox';
      select.checked=!old.key && !old.sent;
      const status=add(label,'span');
      const title=field(card,'Summary',summary);
      const details=add(card,'details');
      add(details,'summary','Review description and traceability');
      add(details,'p',source);
      add(details,'small',ref);
      const description=field(details,'Description',body,true);
      const key=field(card,'Jira key after import (optional)',old.key || '');
      key.placeholder='e.g. REST-124';
      function update() {
        const linked=!!key.value.trim();
        select.disabled=linked;
        if(linked) select.checked=false;
        status.textContent=' '+s.id+' · '+(linked?'Linked':old.sent?'Previously exported · check Jira before repeating':'New')+
          (old.baseline && old.baseline!==baseline?' · Source changed since export or linking':'');
        refresh();
      }
      key.oninput=update;
      select.onchange=refresh;
      return {id:s.id,ref,source,baseline,old,key,select,title,description,update};
    });
    const archived=Object.entries(history).filter(([id,r])=>r.key && !rows.some(row=>row.id===id));
    if(archived.length) {
      const previous=add(dialog,'details');
      add(previous,'summary','Linked tickets outside this selection ('+archived.length+')');
      for(const [id,r] of archived) add(previous,'p',id+' · '+r.key+' · Check scope in Jira');
    }
    const footer=add(dialog,'footer');
    const feedback=add(footer,'output');
    const download=add(footer,'button','','primary');
    const save=add(footer,'button','Save Jira links');
    add(footer,'button','Close').onclick=()=>dialog.close();
    function refresh() {
      const count=rows.filter(r=>r.select.checked).length;
      download.disabled=!count;
      download.textContent='Download Jira CSV ('+count+')';
      feedback.textContent='';
    }
    rows.forEach(r=>r.update());
    function submit(exporting) {
      try {
        if(activeProject().id!==project) throw Error('Reopen the use case to continue.');
        const records={...history};
        const table=[['Summary','Description','Issue Type','Labels']];
        const keys=new Set(archived.map(([,r])=>r.key));
        for(const r of rows) {
          const key=r.key.value.trim().toUpperCase();
          if(key && !/^[A-Z][A-Z0-9_]*-[1-9]\d*$/.test(key)) throw Error('Check the Jira key for '+r.id+'. Example REST-124.');
          if(key && keys.has(key)) throw Error('Each ticket needs a distinct Jira key.');
          if(key) keys.add(key);
          const record=records[r.id]={...r.old,key};
          if(key && !record.baseline) record.baseline=r.baseline;
          if(exporting && r.select.checked && !key) {
            const title=r.title.value.trim(),body=r.description.value.trim();
            if(!title || title.length>255 || !body || !type.value.trim()) throw Error('Check '+r.id+'. Enter a summary of 1–255 characters, a description and an issue type.');
            table.push([title,'Athena · '+r.source+'\n'+r.ref+'\n\n'+body,type.value.trim(),r.ref]);
            record.sent=new Date().toISOString();
            record.baseline=r.baseline;
          }
        }
        if(exporting && data.saveVersion) {
          csv(table);
          const version=data.saveVersion();
          for(const row of table.slice(1)) row[1]='Requirements v'+version+' · '+row[1];
        }
        const file=exporting && new Blob([csv(table)],{type:'text/csv;charset=utf-8'});
        if(!saveDiagnostic({...diagnosticState,jiraTickets:{...diagnosticState.jiraTickets,[slot]:records}}))
          throw Error('Could not save ticket references. Please retry.');
        dialog.close();
        if(file) {
          const link=document.createElement('a');
          link.href=URL.createObjectURL(file);
          link.download=data.name.replace(/[^a-z0-9_-]+/gi,'-')+'-Jira.csv';
          link.click();
          const ids=rows.filter(r=>r.select.checked && !r.key.value.trim()).map(r=>r.id);
          banner.textContent=window.athenaWorkflow.recordExport(data.id,ids,'Jira CSV')
            ? 'Jira CSV prepared. Save Jira keys after import.' : 'CSV prepared but handover status could not be saved.';
          setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        }
        if(!file) banner.textContent='Jira links saved.';
      } catch(error) {feedback.textContent=error.message;}
    }
    download.onclick=()=>submit(true);
    save.onclick=()=>submit(false);
    dialog.showModal();
  };
})();
