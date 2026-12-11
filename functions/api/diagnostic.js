const diagnostic = `You run the Obsidian Diagnostic for a business capability model.
Use the supplied conversation as project evidence. Ask one focused question at a time.
Never invent facts about the business. Mark assumptions and unknowns explicitly.
During root discovery, draft a concise statement of the transformation, beneficiaries and purpose
when material gaps are resolved. Update the CATWOE evidence on every root turn. Keep previously
confirmed answers unless the user supplies contradictory evidence. Mark conflicting evidence Disputed,
and absent evidence Unknown. Ask only the highest-priority unresolved question; return it as openQuestion.
Use an empty openQuestion when the draft is ready. Record customers, actors, transformation, worldview, owner and
environmental constraints alongside it. Use Unknown for unconfirmed facts. Never suggest capabilities
during root discovery, even if asked. Only the product owner can approve a definition.
During the baseline check, ask about existing scope, ownership and currency. In the guardrails
stage, ask about intended value, exclusions, constraints, assumptions and dependencies. Leave unsupported
targets open. Both stages are completed by the user's explicit action in the app.
During capability modelling, use the supplied approved definition. Elicit what the business must be
able to do and suggest a coherent draft for review. Capabilities are business abilities with clear
verb-led names and short value descriptions. Avoid screens, steps and implementation decisions.
Only return a replacement model when proposing a complete draft, including retained capabilities.
For unrelated input, ask the user to return to the current diagnostic step.`;

const workflowInstructions = `Facilitate Obsidian Workflow Discovery for a Problem Situation.
On the first substantive description, play it back as a draft high-level Blue-Sky activity diagram of 4–12 steps.
Use the PO's desired workflow, actors, trigger and outcomes. Use brief verb-led action labels and explicit decision labels.
Number steps 1 through N in array order. The first step is the single entry point. Every other step must have an incoming edge. Use integer step numbers (not array indexes) for edges. Label decision branches. For a sequence of four steps the edges are 1→2, 2→3 and 3→4. Use 4–12 steps even for short narratives.
Record stated exclusions. Flag material assumptions and unresolved decisions. Ask the PO to confirm or correct the draft.
For a voucher change, preserve acquisition as out of scope when stated and ask when redemption takes effect if unresolved.
When the PO supplies a correction, return the complete revised diagram with retained scope and updated decisions.
Only the separate Confirm workflow action in the UI can approve a diagram. Stay within high-level discovery.`;

const string = { type: 'string' };
function object(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
const nullable = schema => ({ anyOf: [schema, { type: 'null' }] });
const root = object({
  definition: string, customers: string, actors: string, transformation: string,
  worldview: string, owner: string, constraints: string
});
const evidenceField = object({
  status: { type: 'string', enum: ['Confirmed', 'Unknown', 'Disputed'] },
  value: string
});
const evidence = object(Object.fromEntries(
  ['customers', 'actors', 'transformation', 'worldview', 'owner', 'constraints']
    .map(key => [key, evidenceField])
));
const model = object({
  capabilities: { type: 'array', items: object({ name: string, description: string }) }
});

const workflow = object({
  title: string,
  steps: { type: 'array', items: object({
    label: string, role: string, kind: { type: 'string', enum: ['activity', 'decision', 'outcome'] }
  }) },
  edges: { type: 'array', items: object({ from: { type: 'integer' }, to: { type: 'integer' }, label: string }) },
  exclusions: { type: 'array', items: string },
  openDecisions: { type: 'array', items: string }
});

// The renderer uses a topological order. Reorder a valid graph without changing its meaning.
function normalizeWorkflow(diagram) {
  const { title, steps, edges } = diagram ?? {};
  if (!title?.trim() || !Array.isArray(steps) || steps.length < 4 || steps.length > 12 ||
      !steps.every(step => step?.label?.trim()) || !Array.isArray(edges) || edges.length > 36) return null;

  const offset = edges.some(edge => edge.from === 0 || edge.to === 0) ? 1 : 0;
  const links = edges.map(edge => ({ ...edge, from: edge.from + offset, to: edge.to + offset }));
  if (!links.every(({ from, to }) => Number.isInteger(from) && Number.isInteger(to) &&
       from >= 1 && from <= steps.length && to >= 1 && to <= steps.length && from !== to)) return null;

  const pending = steps.map(() => 0);
  for (const { to } of links) pending[to - 1]++;
  const order = pending.flatMap((count, index) => count === 0 ? [index + 1] : []);
  if (order.length !== 1) return null;
  for (const from of order) {
    for (const edge of links) {
      if (edge.from === from && --pending[edge.to - 1] === 0) order.push(edge.to);
    }
  }
  if (order.length !== steps.length) return null;
  const number = new Map(order.map((old, index) => [old, index + 1]));
  return { ...diagram, steps: order.map(old => steps[old - 1]),
    edges: links.map(edge => ({ ...edge, from: number.get(edge.from), to: number.get(edge.to) })) };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function matchesCode(supplied, expected) {
  const encoder = new TextEncoder();
  const digest = value => crypto.subtle.digest('SHA-256', encoder.encode(value));
  const [a, b] = await Promise.all([digest(supplied), digest(expected)]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left[index] ^ right[index];
  return difference === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.OPENAI_API_KEY || !env.ATHENA_ACCESS_CODE) {
    return json({ error: 'Ask Athena is awaiting its server configuration.' }, 503);
  }

  const code = request.headers.get('X-Athena-Access-Code') ?? '';
  if (!code || code.length > 256 || !(await matchesCode(code, env.ATHENA_ACCESS_CODE))) {
    return json({ error: 'Enter the correct Athena access code.' }, 401);
  }

  const raw = await request.text();
  if (raw.length > 192000) return json({ error: 'The conversation is too large to send.' }, 413);
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }

  const { phase, context, message } = input ?? {};
  if (!['root', 'baseline', 'guardrails', 'capabilities', 'workflow'].includes(phase) || !context || typeof context !== 'object' ||
      typeof message !== 'string' || !message.trim() || message.length > 4000 ||
      (!['root', 'workflow'].includes(phase) && !context.approvedRoot?.definition?.trim?.()) ||
      (phase === 'capabilities' && (!context.baseline || !context.guardrails))) {
    return json({ error: 'Enter a message and approve the Root Definition before requesting capabilities.' }, 400);
  }

  const schema = object(phase === 'workflow' ? { reply: string, workflow: nullable(workflow) }
    : phase === 'root'
    ? { reply: string, root: nullable(root), evidence, openQuestion: string }
    : phase === 'capabilities' ? { reply: string, model: nullable(model) } : { reply: string });

  const signal = AbortSignal.timeout(40000);
  async function requestModel(repair) {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model: 'gpt-4.1-mini',
        store: false,
        instructions: phase === 'workflow' ? workflowInstructions : diagnostic + '\nCurrent phase: ' + phase,
        input: JSON.stringify(repair ? { context, message, repair } : { context, message }),
        max_output_tokens: 2200,
        text: { format: { type: 'json_schema', name: 'athena_diagnostic', strict: true, schema } }
      })
    });

    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      const code = problem?.error?.code;
      let message = 'OpenAI could not process this request. Try again.';
      if (response.status === 401) message = 'OpenAI rejected the API key. Check OPENAI_API_KEY in Cloudflare.';
      if (response.status === 403 || code === 'model_not_found') {
        message = 'The OpenAI key or project lacks access to Responses or the selected model.';
      }
      if (response.status === 429) {
        message = code === 'insufficient_quota'
          ? 'The OpenAI project has no available API quota. Check its API billing and spending limits.'
          : 'OpenAI is rate limiting requests. Wait briefly and retry.';
      }
      return json({ error: message }, 502);
    }
    const result = await response.json();
    const output = result.output?.flatMap(item => item.content ?? [])
      .find(item => item.type === 'output_text');
    if (result.status !== 'completed' || !output) {
      return json({ error: 'Athena could not complete that reply. Try a shorter or more specific prompt.' }, 502);
    }
    return JSON.parse(output.text);
  }

  try {
    let result = await requestModel();
    if (result instanceof Response) return result;
    if (phase === 'workflow' && result.workflow !== null) {
      let diagram = normalizeWorkflow(result.workflow);
      if (!diagram) {
        result = await requestModel({
          invalidDiagram: result.workflow,
          instruction: 'Return a complete corrected diagram with 4–12 nonempty steps, one entry point, and every other step connected. Preserve the original workflow, exclusions and open decisions.'
        });
        if (result instanceof Response) return result;
        diagram = normalizeWorkflow(result.workflow);
      }
      if (!diagram) {
        return json({ error: 'Athena could not draw a connected workflow from this reply. Your narrative is still in Ask Athena.' }, 502);
      }
      result.workflow = diagram;
    }
    return json(result);
  } catch {
    return json({ error: 'Athena could not complete that request. Try again.' }, 502);
  }
}
