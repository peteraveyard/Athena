// node --test tests/athena-workflows.test.mjs (Node 22+, no external calls or credentials).
import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/diagnostic.js';
import { workflowIssue } from '../workflow-integrity.js';

const short = 'A holiday maker should have the ability to book an excursion with the travel company they booked with.';
const longer = 'A holidaymaker wants to book an excursion with their travel company. The holidaymaker asks which excursions are available. The travel company shows the available options. The holidaymaker selects an excursion and requests a booking. The travel company confirms the booking to the holidaymaker. Please draft this successful workflow and flag any unanswered questions separately.';
const question = 'How should the company identify the original holiday booking?';
const action = (label, role = 'Travel company') => ({ label, role });
const proposal = {
  title: 'Book excursion',
  activities: [action('Request options', 'Holidaymaker'), action('Show available excursions'),
    action('Request booking', 'Holidaymaker'), action('Send confirmation')],
  outcome: action('Booking confirmed', 'Holidaymaker'), exclusions: [], openDecisions: [question]
};
const draft = { reply: question, workflow: proposal };
const edge = (from, to, label = '') => ({ from, to, label });
const step = (label, kind = 'activity') => ({ ...action(label), kind });
const bad = {
  title: 'Excursion', exclusions: [], openDecisions: [],
  steps: [step('Begin'), step('Check original booking'), step('Booking valid?', 'decision'),
    step('Present options'), step('Select excursion'), step('Check availability'),
    step('Available?', 'decision'), step('Process booking'), step('Issue confirmation'),
    step('Booking confirmed', 'outcome')],
  edges: [edge(1,2), edge(2,3), edge(3,4,'Yes'), edge(3,10,'No'), edge(4,5), edge(5,6),
    edge(6,7), edge(7,8,'Yes'), edge(7,10,'No'), edge(8,9), edge(9,10)]
};
const fixed = {
  ...bad, steps: [...bad.steps, step('Booking invalid', 'outcome'), step('Excursion unavailable', 'outcome')],
  edges: bad.edges.map(e => e.label === 'No' ? { ...e, to: e.from === 3 ? 11 : 12 } : e)
};

// Exercise the actual Pages handler with just the upstream Responses service stubbed.
async function send(t, outputs, { message = short, diagram = null, phase = 'workflow', context = {} } = {}) {
  const calls = [];
  const mock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push(JSON.parse(options.body));
    const output = outputs[calls.length - 1];
    if (output instanceof Error) throw output;
    if (output instanceof Response) return output;
    assert.ok(output !== undefined, 'unexpected extra model call');
    return Response.json({ status: 'completed', output: [{ content: [
      { type: 'output_text', text: typeof output === 'string' ? output : JSON.stringify(output) }
    ] }] });
  });
  const request = new Request('https://localhost/api/diagnostic', {
    method: 'POST', headers: { 'X-Athena-Access-Code': 'local-test' },
    body: JSON.stringify({ phase, message, context: { brief: message, turns: [], diagram, ...context } })
  });
  try {
    const res = await onRequestPost({ request, env: { ATHENA_ACCESS_CODE: 'local-test', OPENAI_API_KEY: 'unused' } });
    return { status: res.status, value: await res.json(), calls };
  } finally { mock.mock.restore(); }
}

for (const message of [short, longer]) {
  test('Draft: ' + message.slice(0,65), async t => {
    const { status, value, calls } = await send(t, [draft], { message });
    assert.equal(status, 200);
    assert.equal(calls.length, 1);
    assert.equal(JSON.parse(calls[0].input).message, message);
    const schema = calls[0].text.format.schema.properties;
    assert.equal(schema.decisionUpdates, undefined);
    assert.equal(schema.workflow.anyOf[0].properties.edges, undefined);
    assert.equal(value.reply, question);
    assert.deepEqual(value.workflow.edges, [edge(1,2),edge(2,3),edge(3,4),edge(4,5)]);
    assert.equal(value.workflow.steps.at(-1).kind, 'outcome');
    assert.deepEqual(value.workflow.openDecisions, [question]);
    assert.equal(workflowIssue(value.workflow), '');
  });
}
test('Rejection branches in the supplied example cannot both confirm the booking', () => {
  assert.match(workflowIssue(bad), /shared|success|failure/);
  assert.equal(workflowIssue(fixed), '');
  for (const index of [3,8]) {
    const edges = fixed.edges.map((e,i) => i === index ? {...e, to:10} : {...e});
    const steps = fixed.steps.filter((_,i)=>i !== (index===3?10:11));
    if (index === 3) edges.find(e=>e.to===12).to=11;
    assert.ok(workflowIssue({steps,edges}));
  }
});
test('Reject cycles, indistinguishable branches, dangling nodes and failure leading via activity to success', () => {
  for (const edges of [
    [...fixed.edges,edge(9,2)],fixed.edges.slice(1),
    fixed.edges.map((e,i)=>i===3?{...e,label:'Yes'}:e),
    fixed.edges.map((e,i)=>i===3?{...e,label:''}:e),
    fixed.edges.map((e,i)=>i===3?{...e,to:4}:e),
    fixed.edges.map((e,i)=>i===3?{...e,to:8}:e).concat(edge(4,11,'Alternate'))
  ]) assert.ok(workflowIssue({ ...fixed, edges }));
});
test('A clarification is a valid conversational turn without a diagram', async t => {
  const {value,calls,status}=await send(t,[{reply:question,workflow:null}]);
  assert.equal(status,200); assert.equal(value.reply,question); assert.equal(value.workflow,null); assert.equal(calls.length,1);
});
test('Only one targeted repair; a malformed diagram is never applied',async t=>{
  for (const invalid of [bad, {...proposal, activities:[]}, {...proposal, outcome:action('Available?')}]) {
    const {value,status,calls}=await send(t,[{...draft,workflow:invalid},{...draft,workflow:invalid}]);
    assert.equal(status,200);
    assert.equal(calls.length,2);
    assert.equal(value.workflow,null); assert.match(value.reply,/\?/);
    assert.ok(JSON.parse(calls[1].input).repair.instruction);
  }
});
test('A malformed first reply can recover without resubmitting the business narrative',async t=>{
  const {value,calls}=await send(t,['{',draft]);
  assert.equal(calls.length,2); assert.ok(value.workflow); assert.equal(value.reply,question);
});
test('A prior question stays open unless its numbered answer is reconciled', async t=>{
  const diagram=(await send(t,[draft])).value.workflow;
  const answer={...draft,workflow:{...proposal,openDecisions:[]},decisionUpdates:[{question:1,status:'answered',text:'Use the original reference.'}]};
  const {value,calls}=await send(t,[{...answer,decisionUpdates:[]},answer],{diagram,message:'Use the original reference.'});
  assert.ok(calls[0].text.format.schema.properties.decisionUpdates);
  assert.equal(calls.length,2);assert.deepEqual(value.workflow.openDecisions,[]);
  const failed=await send(t,[draft,draft],{diagram,message:'Change the policy.'});
  assert.equal(failed.value.workflow,null);assert.match(failed.value.reply,/unchanged/);
});
test('An unsafe existing diagram cannot be used as the approved baseline',async t=>{
  const {status,calls}=await send(t,[],{phase:'triage',diagram:bad,context:{revision:1,confirmedRevision:1}});
  assert.equal(status,400);assert.equal(calls.length,0);
});
test('Expanded branches are checked before publication; invalid output retains the validated baseline for review',async t=>{
  const options={phase:'expanded-workflow',diagram:fixed,context:{revision:1,confirmedRevision:1,scenarios:[{id:'S1',title:'Availability'}]}};
  const criteria={given:'A reservation',when:'Available',then:'Confirmed'};
  const good={workflow:fixed,rules:[],criteria:[{scenarioId:'S1',...criteria}]};
  const ok=await send(t,[good],options);
  assert.equal(ok.status,200);assert.equal(ok.calls.length,1);
  const recovery={criteria:{S1:criteria},rules:[],openDecisions:[]};
  const result=await send(t,[{...good,workflow:bad},recovery],options);
  assert.equal(result.status,200);assert.equal(result.value.workflowKept,true);
  assert.deepEqual(result.value.workflow,fixed);
});
test('Diagnostic question is visible exactly once, including question-only replies',async t=>{
  for(const reply of ['An answer.',question,'']) {
    const {value,status}=await send(t,[{reply,root:null,openQuestion:question}],{phase:'root'});
    assert.equal(status,200);
    assert.equal(value.reply.split(question).length,2);
  }
});
test('Timeout and provider failure return explicit, non-success responses',async t=>{
  for(const [failure,expected] of [[new DOMException('time','TimeoutError'),504],[Response.json({error:{}},{status:503}),502]]) {
    const {status,value,calls}=await send(t,[failure]);
    assert.equal(status,expected);assert.ok(value.error);assert.equal(calls.length,1);
  }
});
test('No diagram and no updates leaves a previous open question intact without a repair call',async t=>{
  const diagram=(await send(t,[draft])).value.workflow;
  const guidance={reply:'Could you clarify which customer record you mean?',workflow:null,decisionUpdates:[]};
  const {status,value,calls}=await send(t,[guidance],{diagram,message:'What do you mean?'});
  assert.equal(status,200); assert.equal(calls.length,1);
  assert.equal(value.workflow,null); assert.equal(value.reply,guidance.reply);
  assert.deepEqual(JSON.parse(calls[0].input).context.diagram.openDecisions,[question]);
});
test('An incomplete first generation gets one repair; unsupported conditions cannot masquerade as steps',async t=>{
  const incomplete=Response.json({status:'incomplete',output:[]});
  const {status,value,calls}=await send(t,[incomplete,draft]);
  assert.equal(status,200); assert.equal(calls.length,2); assert.ok(value.workflow);
  const conditional={...draft,workflow:{...proposal,activities:[action('If ineligible, reject request'),...proposal.activities]}};
  const clarification=await send(t,[conditional,{reply:question,workflow:null}]);
  assert.equal(clarification.calls.length,2); assert.equal(clarification.value.workflow,null);
  assert.equal(clarification.value.reply,question);
});

test('Confirmed workflow chat never hands scenario discovery back to the user, even on a missed phrasing',async t=>{
  const result=await send(t,[{workflow:null,reply:'Could you specify any particular scenarios or exceptions you would like to focus on first during the triage?'}],
    {message:'I am ready for the next activity.',diagram:null,context:{progress:{nextStage:'triage',revision:4,confirmedRevision:4}}});
  assert.equal(result.status,200);
  assert.equal(result.value.workflow,null);
  assert.match(result.value.reply,/Start Scenario Triage/);
  assert.doesNotMatch(result.value.reply,/\?/);
  assert.match(result.calls[0].instructions,/Do not ask a discovery question/);
});
test('The scenario generation endpoint uses the confirmed workflow and requests a first pass, not a discovery interview',async t=>{
  const diagram={title:'Book excursion',openDecisions:[],exclusions:[],
    steps:['Request information','Select excursion','Book excursion','Booking confirmed'].map((label,i)=>({
      label,role:'Travel company',kind:i===3?'outcome':'activity'})),
    edges:[1,2,3].map(from=>({from,to:from+1,label:''}))};
  const scenarios=[{title:'Excursion available',pathType:'Success',condition:'Seats available',outcome:'Booking confirmed',question:'',steps:[1,2,3,4]},
    {title:'Excursion full',pathType:'Exception',condition:'No places remaining',outcome:'Not booked',question:'Offer another date?',steps:[2]}];
  const result=await send(t,[{scenarios}],{phase:'triage',diagram,context:{revision:4,confirmedRevision:4,capability:'Manage excursions'}});
  assert.equal(result.status,200);
  assert.deepEqual(result.value.scenarios,scenarios);
  assert.match(result.calls[0].instructions,/Include the successful path first/);
  assert.equal(JSON.parse(result.calls[0].input).context.capability,'Manage excursions');
  assert.deepEqual(result.calls[0].text.format.schema.required,['scenarios']);
});

test('A legitimate question about a workflow correction is not suppressed while triage is ready', async t=>{
  const reply='Which scenarios does the new eligibility rule apply to?';
  const result=await send(t,[{workflow:null,reply}],{message:'Change the eligibility rule.',
    context:{progress:{nextStage:'triage',revision:4,confirmedRevision:4}}});
  assert.equal(result.status,200);
  assert.equal(result.value.reply,reply);
});

test('The permission question from the live handover cannot be returned as another chat gate',async t=>{
  const reply='You have confirmed the workflow. I will now propose candidate scenarios. Does that sound good for starting Scenario Triage?';
  const result=await send(t,[{workflow:null,reply}],{message:'We are ready to continue with the next activity.',
    context:{progress:{nextStage:'triage',revision:4,confirmedRevision:4}}});
  assert.equal(result.status,200);
  assert.equal(result.value.workflow,null);
  assert.match(result.value.reply,/Start Scenario Triage/);
  assert.doesNotMatch(result.value.reply,/\?/);
});
