import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { workflowIssue } from '../workflow-integrity.js';

const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const prompt = 'Walk me through creating a root definition. What do I do first?';
const question = 'Which business process are we looking at?';

// Run the actual form listeners and renderers against a minimal DOM. No saved projects or API key.
function app(workflow = false) {
  const nodes = new Map();
  const node = () => ({
    hidden: true, open:false, readOnly:false, disabled:false, elements: [], options: [], value:'', textContent:'', dataset:{}, style:{}, listeners:{},
    classList:{ add(){},remove(){},toggle(){} },querySelectorAll:()=>[], querySelector:()=>null,
    children:[],attributes:{},before(){},after(){},
    append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
    focus(){},setAttribute(name,value){this.attributes[name]=value;},scrollIntoView(){ this.scrolled=true; },
    addEventListener(name,fn){ (this.listeners[name] ??= []).push(fn); }
  });
  function get(id) {
    if (!nodes.has(id)) nodes.set(id,node());
    return nodes.get(id);
  }
  const sandbox = vm.createContext({
    document:{getElementById:get,createElement:node,createElementNS:node,querySelector:()=>null,
      querySelectorAll:()=>[],addEventListener(){}},
    localStorage:{getItem(){},setItem(){}}, activeProject:()=>({id:'demo',name:'Demo'}),
    ResizeObserver:class {observe(){} disconnect(){}}, requestAnimationFrame(){}, crypto, AbortController, setTimeout, clearTimeout, SyntaxError, TypeError, workflowIssue,
    addEventListener(){}, FormData, structuredClone
  });
  sandbox.window = sandbox;
  vm.runInContext(source('diagnostic-ui.js'),sandbox);
  if (workflow) {
    vm.runInContext("diagnosticState.problemSituations=[{id:'case',name:'Excursion',state:{brief:'',revision:0,diagram:null,confirmedRevision:null,turns:[]}}]",sandbox);
    vm.runInContext(source('workflow-discovery.js').replace(/^import .*;/,' "use strict";'),sandbox);
    assert.ok(sandbox.athenaWorkflow.problemSelected());
  }
  get('diagnostic-code').value='local-test';
  const input=get('diagnostic-message');
  async function submit(fetch) {
    sandbox.fetch=fetch;
    const event={preventDefault(){},stopImmediatePropagation(){this.stopped=true;}};
    for(const handler of get('diagnostic-prompt').listeners.submit.slice().reverse()) {
      await handler(event);
      if(event.stopped) break;
    }
    assert.equal(input.readOnly,false);
    assert.equal(get('diagnostic-send').disabled,false);
  }
  return {get,input,submit,sandbox};
}
test('A closed diagnostic summary opens on a conversational answer without a root',async()=>{
  const {get,input,submit}=app();
  input.value=prompt;
  await submit(async()=>Response.json({reply:'Identify the system.',root:null,openQuestion:question}));
  assert.equal(get('diagnostic-summary').open,true);
  assert.equal(get('diagnostic-summary').hidden,false);
  assert.equal(get('diagnostic-reply').textContent,'Identify the system.\n\n'+question);
  assert.equal(get('latest-turn').scrolled,true);
  assert.equal(get('latest-turn').children[0].children[1].textContent,question);
  get('diagnostic-summary').open=false;
  input.value='Continue';
  await submit(async()=>Response.json({reply:question,root:null,openQuestion:question}));
  assert.equal(get('diagnostic-summary').open,true);
  assert.equal(get('diagnostic-reply').textContent,question);
});
for(const workflow of [false,true]) {
  const area=workflow?'Workflow':'Diagnostic';
  test(area+': malformed replies, service failures and timeouts leave the input available for retry',async()=>{
    const {get,input,submit,sandbox}=app(workflow);
    for(const response of [Response.json({reply:' '}),new Response('<html>Bad gateway</html>',{status:502}),
      Response.json({error:'Please retry.'},{status:502})]) {
      input.value=prompt;
      await submit(async()=>response);
      assert.equal(input.value,prompt);
      assert.match(get('diagnostic-status').textContent,/retry/i);
    }
    sandbox.setTimeout=fn=>{fn();};
    await submit(async()=>{throw new DOMException('Aborted','AbortError');});
    assert.equal(input.value,prompt);
    assert.match(get('diagnostic-status').textContent,/timed out/);
  });
}
test('A workflow clarification appears beside Send without a diagram',async()=>{
  const {get,input,submit}=app(true);
  input.value='Book an excursion';
  await submit(async()=>Response.json({reply:question,workflow:null}));
  assert.equal(get('latest-turn').children[0].children[1].textContent,question);
  assert.equal(get('latest-turn').scrolled,true);
  assert.equal(input.value,'');
});
test('A bad graph from a stale server is not saved, and the corrected success path renders on retry',async()=>{
  const {get,input,submit,sandbox}=app(true);
  const workflow={
    title:'Excursion',exclusions:[],openDecisions:[],
    steps:['Request booking','Eligible?','Process request','Booking confirmed'].map((label,i)=>({
      role:'Agent',label,kind:['activity','decision','activity','outcome'][i]
    })),
    edges:[{from:1,to:2,label:''},{from:2,to:3,label:'Yes'},{from:2,to:4,label:'No'},{from:3,to:4,label:''}]
  };
  input.value='Book an excursion';
  await submit(async()=>Response.json({reply:'Diagram ready.',workflow}));
  assert.match(get('diagnostic-status').textContent,/shared|success|failure/);
  assert.equal(input.value,'Book an excursion');
  assert.equal(vm.runInContext('diagnosticState.problemSituations[0].state.revision',sandbox),0);
  workflow.edges.splice(2,1);
  workflow.edges[1].label='';
  workflow.steps[1]={role:'Company',label:'Show options',kind:'activity'};
  await submit(async()=>Response.json({reply:'Please review the draft.',workflow}));
  assert.equal(get('latest-turn').children[0].children[1].textContent,'Please review the draft.');
  assert.equal(vm.runInContext('diagnosticState.problemSituations[0].state.revision',sandbox),1);
});

function content(node) {
  return node.textContent + node.children.map(content).join('');
}
for(const workflow of [false,true]) {
  test((workflow?'Discovery':'Capability')+': latest question first, full reverse history, original API order and no stale reply cue',async()=>{
    const {get,input,submit,sandbox}=app(workflow);
    const reply = (text,openQuestion='') => async()=>Response.json({reply:text,workflow:null,root:null,openQuestion});
    const first = 'Describe the booking process.';
    input.value=first;
    await submit(reply('I understand the aim. '+question));
    assert.equal(get('diagnostic-history').hidden,false);
    assert.equal(get('message-label').textContent,'Your reply');
    assert.match(content(get('latest-turn')),/Your turn/);
    assert.equal(get('latest-turn').children[0].children[1].textContent,question);
    assert.ok(content(get('latest-turn')).endsWith('I understand the aim.'));
    get('diagnostic-transcript').scrollTop=540;
    input.value='Excursions';
    await submit(async(url,opts)=>{
      const history=JSON.parse(opts.body).context.turns;
      assert.deepEqual(history.map(t=>t.speaker),['You','Athena']);
      assert.equal(history[0].message,first);
      return Response.json({reply:'No decisions outstanding.',workflow:null,root:null,openQuestion:''});
    });
    assert.equal(get('diagnostic-transcript').scrollTop,0);
    assert.equal(content(get('latest-turn')),'AthenaNo decisions outstanding.');
    assert.equal(get('message-label').textContent,'Your message');
    assert.deepEqual(get('earlier-turns').children.map(content),['YouExcursions','AthenaI understand the aim. '+question,'You'+first]);
    assert.equal(vm.runInContext(workflow?'diagnosticState.problemSituations[0].state.turns[0].message':'diagnosticState.turns[0].message',sandbox),first);
  });
}
test('Use-case changes hide stale questions and reset the task menu',()=>{
  const {get,sandbox}=app(true);
  const toggle=get('task-toggle');
  assert.equal(toggle.hidden,false);
  toggle.listeners.click[0]();
  assert.equal(get('task-menu').hidden,false);
  assert.equal(toggle.attributes['aria-expanded'],'true');
  vm.runInContext("diagnosticState.problemSituations[0].state.turns=[{speaker:'Athena',message:'Which actor?'}]; athenaWorkflow.render()",sandbox);
  assert.equal(get('message-label').textContent,'Your reply');
  vm.runInContext("diagnosticState.problemSituations.push({id:'other',name:'Second',state:{brief:'',revision:0,diagram:null,confirmedRevision:null,turns:[]}}); diagnosticState.activeProblemId='other'; athenaWorkflow.render()",sandbox);
  assert.equal(get('task-menu').hidden,true);
  assert.equal(get('diagnostic-history').hidden,true);
  assert.equal(get('latest-turn').children.length,0);
  assert.equal(get('message-label').textContent,'Your message');
  assert.equal(get('earlier-turns').children.length,0);
  vm.runInContext("diagnosticState.activeProblemId='case'; athenaWorkflow.render()",sandbox);
  assert.match(content(get('latest-turn')),/Which actor/);
  assert.equal(get('task-menu').hidden,true);
});
test('Saved conversations render safely without turning pasted markup into HTML',()=>{
  const {sandbox,get}=app();
  const message='<b>Review & reply</b>';
  sandbox.renderConversation([{speaker:'You',message:'What?'},{speaker:'Athena',message}],question);
  assert.equal(content(get('latest-turn')).split(question).length,2);
  assert.equal(get('latest-turn').children[0].children.at(-1).textContent,message);
  assert.equal(get('latest-turn').children[0].children.at(-1).children.length,0);
  assert.equal(content(get('earlier-turns')),'YouWhat?');
});
test('The always-visible transcript follows Send in the sidebar, not the diagnostic summary',()=>{
  const html=source('index.html');
  const ids=['task-menu','workflow-task-list','mandatory-task-list','diagnostic-prompt','diagnostic-send','diagnostic-history','discovery-action','diagnostic-transcript','latest-turn','earlier-turns','workflow-edit-controls'];
  const indexes=ids.map(id=>html.indexOf('id="'+id+'"'));
  assert.ok(indexes.every((index,i)=>index>=0 && (!i || indexes[i-1]<index)));
  assert.match(html,/<div id="task-menu" hidden>/);
  assert.ok(indexes.at(-1)<html.indexOf('</aside>'));
  assert.equal(html.match(/id="diagnostic-transcript"/g).length,1);
  assert.doesNotMatch(source('workflow-discovery.js'),/['"]Full conversation['"]/i);
});
test('Questions from the user and older Athena turns do not mark the current answer as waiting',()=>{
  const {sandbox,get}=app();
  const turns=[{speaker:'Athena',message:'What is the trigger?'},{speaker:'You',message:'Could it be a phone call?'}];
  sandbox.renderConversation(turns);
  assert.equal(get('message-label').textContent,'Your message');
  assert.doesNotMatch(content(get('latest-turn')),/Your turn/);
  sandbox.renderConversation([...turns,{speaker:'Athena',message:'Who calls?\nWho takes the call?'}]);
  assert.match(content(get('latest-turn')),/Your turn/);
  assert.ok(content(get('latest-turn')).endsWith('Who calls?\nWho takes the call?'));
  sandbox.renderConversation([]);
  assert.equal(get('diagnostic-history').hidden,true);
});
test('Project change clears the diagnostic transcript even when the last view had a question',()=>{
  const {sandbox,get}=app();
  vm.runInContext("diagnosticState.turns=[{speaker:'Athena',message:'Which owner?'}];renderDiagnostic()",sandbox);
  assert.match(content(get('latest-turn')),/Which owner/);
  vm.runInContext("diagnosticState={turns:[],root:null,rootApproved:false,draft:null,approved:null};renderDiagnostic()",sandbox);
  assert.equal(get('diagnostic-history').hidden,true);
  assert.equal(content(get('latest-turn')),'');
  assert.equal(get('message-label').textContent,'Your message');
});

// Exercise the native editor, not a mocked chat route. Simulate only the saved project and network.
function excursion(progress={}) {
  const ui=app(true), {sandbox}=ui;
  sandbox.athenaProjects={save(){},rootCanvasCapabilities:()=>[{id:'travel',name:'Manage excursions'}]};
  const labels=['Request excursion','Select excursion','Confirm booking','Booking confirmed'];
  const diagram={title:'Book excursion',openDecisions:[],exclusions:[],
    steps:labels.map((label,i)=>({label,role:'Travel company',kind:i===3?'outcome':'activity'})),
    edges:[1,2,3].map(from=>({from,to:from+1,label:''}))};
  const state=()=>vm.runInContext('diagnosticState.problemSituations[0].state',sandbox);
  Object.assign(state(),{diagram,brief:'Book an excursion',revision:4,confirmedRevision:4,
    capabilityAssignment:{id:'travel',confirmed:true},...progress});
  sandbox.athenaWorkflow.render();
  return {...ui,state};
}
async function nextStep(ui,question='What next?') {
  const original=ui.state();
  let calls=0;
  ui.input.value=question;
  await ui.submit(async()=>{calls++;throw new Error('No model needed for navigation');});
  const state=ui.state();
  assert.equal(calls,0);
  assert.equal(ui.input.value,'');
  assert.equal(state.diagram,original.diagram);
  assert.equal(state.revision,original.revision);
  assert.equal(state.confirmedRevision,original.confirmedRevision);
  assert.equal(state.triage,original.triage);
  assert.equal(state.turns.at(-2).message,question);
  return state.turns.at(-1).message;
}
test('After confirmation a neutral question leads directly to Scenario Triage without redrafting',async()=>{
  const ui=excursion();
  ui.get('diagnostic-code').value='';
  for(const message of ['What next?', 'What should we do next, and why?', 'What is the next step?', 'I’ve confirmed the Blue-Sky workflow. What next?', 'OK Athena, what’s next?', 'Where do we go from here?']) {
    const answer=await nextStep(ui,message);
    assert.match(answer,/Scenario Triage/);
    assert.doesNotMatch(answer,/stakeholders|implementation|assign to a capability/i);
    assert.equal(ui.get('discovery-action').children[0].textContent,'Start Scenario Triage');
  }
  assert.equal(ui.state().triage,undefined);
});
test('Confirmation proactively guides the analyst. Pressing Start generates candidates',async()=>{
  const ui=excursion({confirmedRevision:null});
  const find=(node,label)=>node.textContent===label ? node : (node.children||[]).map(child=>find(child,label)).find(Boolean);
  const confirm=find(ui.get('workflow-edit-controls'),'Confirm workflow');
  const requests=[];
  ui.sandbox.fetch=async(url,opts)=>{
    requests.push(JSON.parse(opts.body));
    return Response.json({scenarios:[{title:'No seats',steps:[2],pathType:'Exception',condition:'Fully booked',
      outcome:'Not booked',question:'Offer another date?'}]});
  };
  confirm.listeners.click[0]();
  assert.equal(ui.state().confirmedRevision,4);
  assert.match(ui.state().turns.at(-1).message,/Scenario Triage/);
  assert.equal(requests.length,0);
  const start=ui.get('discovery-action').children[0];
  assert.equal(start.textContent,'Start Scenario Triage');
  await start.listeners.click[0]();
  assert.equal(requests.length,1);
  assert.equal(requests[0].phase,'triage');
  assert.equal(requests[0].context.confirmedRevision,4);
  assert.ok(ui.state().triage,ui.get("diagnostic-status").textContent);assert.equal(ui.state().triage.scenarios.length,1);
  assert.match(await nextStep(ui),/Offer another date/);
  assert.equal(ui.get('discovery-action').children[0].textContent,'Review Scenario Triage');
});
test('A missing or removed capability is a prerequisite, not the end of discovery',async()=>{
  for (const capabilityAssignment of [undefined,{id:'removed',confirmed:true}]) {
    const ui=excursion({capabilityAssignment});
    const reply=await nextStep(ui);
    assert.match(reply,/Scenario Triage/); assert.match(reply,/Assign to a capability/);
    assert.equal(ui.get('discovery-action').children[0].textContent,'Assign to a capability');
    assert.equal(ui.state().capabilityAssignment,capabilityAssignment);
  }
});
test('Current revision, open questions and stale scenarios take precedence over old confirmations',async()=>{
  const ui=excursion({confirmedRevision:3});
  assert.match(await nextStep(ui),/Confirm workflow/);
  ui.state().diagram.openDecisions.push('Which travel company?');
  assert.match(await nextStep(ui),/Which travel company/);
  ui.state().diagram.openDecisions=[];
  ui.state().confirmedRevision=4;
  ui.state().triage={workflowRevision:3,confirmed:false,scenarios:[]};
  assert.match(await nextStep(ui),/earlier workflow/);
  assert.equal(ui.get('discovery-action').children[0].textContent,'Refresh scenarios');
});
test('A business question mentioning next goes to the analyst with the actual progress, not the navigation shortcut',async()=>{
  const ui=excursion();
  ui.input.value='What happens next if the booking is invalid?';
  let context;
  await ui.submit(async(url,opts)=>{
    context=JSON.parse(opts.body).context;
    return Response.json({reply:'Should the original booking be preserved?',workflow:null});
  });
  assert.equal(context.progress.nextStage,'triage');
  assert.equal(context.progress.capability,'Manage excursions');
  assert.equal(context.progress.revision,context.progress.confirmedRevision);
  assert.equal(ui.state().turns.at(-1).message,'Should the original booking be preserved?');
});

const excursionPaths = [
  {title:'Booking confirmed',steps:[1,2,3,4],pathType:'Success',condition:'Seats available',outcome:'Booked',question:''},
  {title:'Excursion full',steps:[2],pathType:'Exception',condition:'No places left',outcome:'Not booked',question:'Offer another date?'}
];
test('A typed start, request for candidates or acceptance of the offer drafts paths before asking for policy',async()=>{
  for (const message of ['Start Scenario Triage', 'Let’s proceed with Scenario Triage.', 'Can you suggest some scenarios?',
    'Please generate the scenario list', 'What scenarios should we consider?', 'Yes please', 'Go ahead']) {
    const ui=excursion();
    await nextStep(ui);
    const original=ui.state();
    const calls=[];
    ui.input.value=message;
    await ui.submit(async(url,opts)=>{
      calls.push(JSON.parse(opts.body));
      return Response.json({scenarios:excursionPaths});
    });
    assert.deepEqual(calls.map(c=>c.phase),['triage'],message);
    assert.equal(calls[0].context.capability,'Manage excursions');
    assert.equal(calls[0].context.confirmedRevision,4);
    const state=ui.state();
    assert.equal(state.diagram,original.diagram);
    assert.equal(state.confirmedRevision,4);
    assert.equal(state.triage.confirmed,false);
    assert.equal(state.triage.scenarios.length,2);
    assert.equal(state.triage.scenarios[1].id,'SC-02');
    assert.equal(state.turns.at(-2).message,message);
    assert.match(state.turns.at(-1).message,/drafted 2 scenarios/);
    assert.doesNotMatch(state.turns.at(-1).message,/\?/);
    assert.equal(ui.get('message-label').textContent,'Your message');
    assert.equal(ui.input.value,'');
    const triage=state.triage;
    triage.scenarios[1].answer='No alternate dates';
    await nextStep(ui,'Start Scenario Triage');
    assert.equal(ui.state().triage,triage);
    assert.equal(triage.scenarios[1].answer,'No alternate dates');
  }
});
test('A start command honours missing prerequisites and does not invent approval',async()=>{
  for (const [progress,needed] of [[{confirmedRevision:null},/Confirm workflow/],
      [{capabilityAssignment:undefined}, /Assign to a capability/],
      [{triage:{workflowRevision:3,confirmed:false,scenarios:[]}},/earlier workflow/]]) {
    const ui=excursion(progress);
    assert.match(await nextStep(ui,'Start Scenario Triage'),needed);
  }
});
test('An unrelated yes, a question about triage or a condition is not an instruction to generate',async()=>{
  for (const message of ['Yes please','What is Scenario Triage?', 'Do not start Scenario Triage', 'What happens if no places are available?', 'Start Scenario Triage only if the booking is valid']) {
    const ui=excursion();
    ui.input.value=message;
    let phase;
    await ui.submit(async(url,opts)=>{
      phase=JSON.parse(opts.body).phase;
      return Response.json({reply:'No change.',workflow:null});
    });
    assert.equal(phase,'workflow',message);
    assert.equal(ui.state().triage,undefined);
  }
});
test('Triage errors preserve the typed request and do not replace the workflow or create a ghost list',async()=>{
  for (const error of [Response.json({error:'Try later.'},{status:502}),Response.json({scenarios:[]})]) {
    const ui=excursion();
    const before=ui.state();
    ui.input.value='Start Scenario Triage';
    await ui.submit(async()=>error);
    assert.equal(ui.input.value,'Start Scenario Triage');
    assert.equal(ui.state(),before);
    assert.match(ui.get('diagnostic-status').textContent,/try/i);
  }
});

test('A new use case explains the prerequisite without treating the start command as the brief',async()=>{
  const ui=app(true);
  ui.input.value='Start Scenario Triage';
  await ui.submit(async()=>{throw Error('Do not generate a workflow from a navigation command');});
  assert.match(content(ui.get('latest-turn')),/Scenario Triage needs a confirmed workflow/);
  assert.equal(vm.runInContext('diagnosticState.problemSituations[0].state.brief',ui.sandbox),'');
  assert.equal(ui.input.value,'');
});
test('Scenario Triage times out visibly so a typed start can be retried',async()=>{
  const ui=excursion();
  ui.sandbox.setTimeout=fn=>{fn();};
  ui.input.value='Start Scenario Triage';
  await ui.submit(async(url,opts)=>{opts.signal.throwIfAborted();});
  assert.equal(ui.state().triage,undefined);
  assert.equal(ui.input.value,'Start Scenario Triage');
  assert.match(ui.get('diagnostic-status').textContent,/timed out/);
  assert.equal(ui.input.readOnly,false);
});

const lastOffer = 'You have confirmed the workflow: Holiday Customer finds holiday destination on website, then confirms excursion booking. Since all decisions are resolved, the next step is to begin Scenario Triage. I will now propose candidate scenarios. Does that sound good for starting Scenario Triage?';
const loopTranscript = () => [{speaker:'You',message:'Begin scenario triage'}, {speaker:'Athena',message:lastOffer}];
const scenarioReply = () => Response.json({scenarios:excursionPaths});
test('The actual permission-loop question on a saved confirmed case hands Yes straight to triage',async()=>{
  for (const message of ['Yes','Yes please','OK go ahead','Go ahead','Please do','Yes, it does','That sounds good','Begin scenario triage','Lets do the scenario triage now','Can we please begin the scenario triage?']) {
    const ui=excursion({turns:loopTranscript()});
    assert.equal(ui.get('discovery-action').children[0].textContent,'Start Scenario Triage');
    assert.doesNotMatch(content(ui.get('latest-turn')),/Does that sound good/);
    assert.equal(ui.state().turns.at(-1).message,lastOffer);
    assert.equal(ui.get('message-label').textContent,'Your message');
    const calls=[];
    ui.input.value=message;
    await ui.submit(async(url,opts)=>{calls.push(JSON.parse(opts.body).phase);return scenarioReply();});
    assert.deepEqual(calls,['triage'],message);
    assert.equal(ui.state().confirmedRevision,4);
    assert.equal(ui.state().triage?.scenarios.length,2);
    assert.equal(ui.state().turns.at(-2).message,message);
  }
});
test('Begin before confirmation gives one explicit combined control. One click confirms that revision and starts once',async()=>{
  const ui=excursion({confirmedRevision:null});
  const answer=await nextStep(ui,'Begin scenario triage');
  assert.match(answer,/Confirm workflow and start Scenario Triage/);
  assert.equal(ui.state().confirmedRevision,null);
  const button=ui.get('discovery-action').children[0];
  assert.equal(button.textContent,'Confirm workflow and start Scenario Triage');
  const calls=[];
  ui.sandbox.fetch=async(url,opts)=>{calls.push(JSON.parse(opts.body));return scenarioReply();};
  const started=button.listeners.click[0]();
  await button.listeners.click[0]();
  await started;
  assert.equal(calls.length,1);
  assert.equal(calls[0].phase,'triage');
  assert.equal(calls[0].context.confirmedRevision,4);
  assert.equal(ui.state().triage.scenarios.length,2);
});
test('A saved chat claim cannot approve a draft and a change of revision cancels the old handover',async()=>{
  const ui=excursion({confirmedRevision:null,turns:loopTranscript()});
  assert.match(content(ui.get('latest-turn')),/still marked Draft/);
  await nextStep(ui,'Yes');
  assert.equal(ui.state().confirmedRevision,null);
  const action=ui.get('discovery-action').children[0];
  ui.state().revision++;
  ui.sandbox.athenaWorkflow.render();
  assert.equal(ui.get('discovery-action').children[0].textContent,'Review draft');
  await action.listeners.click[0]();
  assert.equal(ui.state().confirmedRevision,null);
  assert.equal(ui.state().triage,undefined);
});
test('An offer on a saved case with open decisions does not skip them or claim that the case was approved',async()=>{
  const ui=excursion({turns:loopTranscript()});
  ui.state().diagram.openDecisions=['Who checks availability?'];
  assert.match(await nextStep(ui,'Yes please'),/Who checks availability/);
  assert.equal(ui.state().triage,undefined);
});
test('A repeated workflow in a different field order does not erase confirmation. A genuine edit does.',async()=>{
  const ui=excursion();
  const original=ui.state().diagram;
  const {steps,edges,title,exclusions,openDecisions}=original;
  const workflow={openDecisions,steps,edges,title,exclusions};
  ui.input.value='Tell me about this handover';
  await ui.submit(async()=>Response.json({reply:lastOffer,workflow}));
  assert.equal(ui.state().diagram,original);
  assert.equal(ui.state().revision,4);
  assert.equal(ui.state().confirmedRevision,4);
  assert.doesNotMatch(ui.state().turns.at(-1).message,/sound good/);
  ui.input.value='Replace Select excursion with Pick a tour';
  await ui.submit(async()=>Response.json({reply:'Check the new label.',workflow:{...workflow,steps:steps.map((item,i)=>i===1?{...item,label:'Pick a tour'}:item)}}));
  assert.equal(ui.state().confirmedRevision,null);
  assert.equal(ui.state().revision,5);
  assert.equal(ui.state().diagram.steps[1].label,'Pick a tour');
});
test('A yes to a business question, a refusal or a conditional instruction is never blanket authority',async()=>{
  for (const [msg,last] of [['Yes','Should excursion cancellation be included in Scenario Triage?'],
    ['Yes','Does that sound good for starting Scenario Triage? Is payment required?'],
    ['No',lastOffer],['Yes, but first change the booking steps',lastOffer],['Do not begin Scenario Triage',lastOffer]]) {
    const ui=excursion({turns:[{speaker:'Athena',message:last}]});
    ui.input.value=msg;
    const phases=[];
    await ui.submit(async(url,opts)=>{phases.push(JSON.parse(opts.body).phase);return Response.json({reply:'Understood.',workflow:null});});
    assert.deepEqual(phases,['workflow']);
    assert.equal(ui.state().triage,undefined);
  }
});

test('The exact Begin scenario triage command works before and after a page redraw, without a previous offer',async()=>{
  const ui=excursion({turns:[]});
  ui.sandbox.athenaWorkflow.render();
  assert.equal(ui.get('diagnostic-history').hidden,false);
  assert.equal(ui.get('discovery-action').children[0].textContent,'Start Scenario Triage');
  const calls=[];
  ui.input.value='Begin scenario triage';
  await ui.submit(async(url,opts)=>{calls.push(JSON.parse(opts.body).phase);return scenarioReply();});
  assert.deepEqual(calls,['triage']);
  assert.equal(ui.state().triage.scenarios.length,2);
  ui.sandbox.athenaWorkflow.render();
  await nextStep(ui,'Begin scenario triage');
  assert.equal(ui.state().triage.scenarios.length,2);
});
test('An unlinked or blocked saved case shows the specific action instead of another invitation',async()=>{
  for(const [progress,label] of [[{capabilityAssignment:undefined},'Assign to a capability'],
    [{confirmedRevision:null},'Confirm workflow and start Scenario Triage']]){
    const ui=excursion({...progress,turns:loopTranscript()});
    assert.equal(ui.get('discovery-action').children[0].textContent,label);
    assert.match(content(ui.get('latest-turn')),new RegExp(label));
    assert.equal(ui.state().triage,undefined);
  }
});
