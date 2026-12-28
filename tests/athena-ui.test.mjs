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
    hidden: true, open:false, elements: [], options: [], value:'', textContent:'', dataset:{}, style:{}, listeners:{},
    classList:{ add(){},remove(){},toggle(){} },querySelectorAll:()=>[], querySelector:()=>null,
    before(){},after(){},append(){},replaceChildren(){},focus(){},setAttribute(){},scrollIntoView(){ this.scrolled=true; },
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
  assert.equal(get('diagnostic-reply').scrolled,true);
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
  assert.equal(get('view-answer').textContent,question);
  assert.equal(get('view-answer').scrolled,true);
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
  assert.equal(get('view-answer').textContent,'Please review the draft.');
  assert.equal(vm.runInContext('diagnosticState.problemSituations[0].state.revision',sandbox),1);
});
