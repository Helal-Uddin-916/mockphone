// For AI coding tools: "npx mockphone mcp" lets them read the phone, so they can test a login on their own.
// It speaks MCP over standard input and output: https://modelcontextprotocol.io/specification/2026-07-28
// Older tools start with "initialize": https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const VERSION = '2026-07-28';
const OLD_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const RECENT = 120_000; // an OTP that is older than this is not from the login that is tested now
const CHECK_EVERY = 100;
const PROBLEMS = ['normal', 'late', 'lost', 'off', 'swapped', 'refused'];

const serverInfo = { name: 'mockphone', version: JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version };
const instructions = 'MockPhone catches the SMS and WhatsApp messages of a project on this computer. To test an OTP login: start the project with "npx mockphone <start command>", open it on localhost, send the OTP on the page, call get_otp with the same phone number, and type the code into the page. No real message is sent, so use an invented number like +919876543210.';

const phoneNumber = { type: 'string', description: 'With + and the country code, like +919876543210' };
const app = { type: 'string', enum: ['sms', 'whatsapp'], description: 'Only messages of this app. Leave it out for both' };
const tools = [
  {
    name: 'get_otp',
    description: 'Returns the newest OTP that came to a phone number in the last 2 minutes, or waits for it. Call it after you sent the OTP on the page. It never returns the same message twice, so after "send again" you get the new one.',
    inputSchema: { type: 'object', properties: { phone_number: phoneNumber, app, wait_seconds: { type: 'number', minimum: 0, maximum: 60, description: 'How long to wait, normally 15' } }, required: ['phone_number'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'read_messages',
    description: 'Returns the last 20 messages on the phone, newest first, with the full text. A message can have a "note" about a mistake that would stop the real SMS.',
    inputSchema: { type: 'object', properties: { phone_number: phoneNumber, app } },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'test_problem',
    description: 'Tests what the page does when an OTP has a problem: "late" (10 seconds late), "lost" (never arrives), "off" (the phone is switched off), "swapped" (the first OTP waits until you send again, then the new one arrives and the old one 3 seconds after it), "refused" (the SMS company answers with "too many requests"). It stays on for this number until you set "normal".',
    inputSchema: { type: 'object', properties: { phone_number: phoneNumber, problem: { type: 'string', enum: PROBLEMS } }, required: ['phone_number', 'problem'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const phone = `http://127.0.0.1:${Number(process.env.MOCKPHONE_PORT) || 4000}`;
async function ask(path, options) {
  const response = await fetch(phone + path, { ...options, signal: AbortSignal.timeout(2000) }).catch(() => {
    throw new Error(`MockPhone is not running on ${phone}. Start the project with it, like: npx mockphone npm run dev. If its terminal shows another port, set MOCKPHONE_PORT for this MCP server.`);
  });
  if (response.status === 204) return { problem: null };
  const answer = await response.json().catch(() => null);
  if (response.status === 400 && answer?.message) throw new Error(answer.message);
  if (!response.ok || !Array.isArray(answer)) throw new Error(`The program on ${phone} is not MockPhone. Set MOCKPHONE_PORT for this MCP server to the port that MockPhone shows in its terminal.`);
  return { messages: answer, problem: response.headers.get('x-mockphone-problem') };
}
const read = (to, only) => ask(`/messages?${new URLSearchParams({ ...(to && { to }), ...(only && { app: only }) })}`);

const given = new Set(); // messages that get_otp returned, and older ones
const run = {
  async get_otp({ phone_number: to, app: only, wait_seconds: wait = 15 }, stopped) {
    if (!to) throw new Error('get_otp needs a phone_number, like +919876543210.');
    const since = Date.now() - RECENT;
    const end = Date.now() + Math.min(60, Math.max(0, Number(wait) || 0)) * 1000;
    for (;;) {
      const { messages, problem } = await read(to, only);
      const place = messages.findIndex((one) => one.code && one.time > since && !given.has(one.id));
      if (place >= 0) {
        for (const { id } of messages.slice(place)) given.add(id);
        return { otp: messages[place].code, message: messages[place] };
      }
      if (stopped.aborted) return null;
      if (Date.now() >= end) {
        const other = [...new Set((await read()).messages.filter((one) => one.time > since && !messages.some(({ id }) => id === one.id)).map((one) => `${one.to} (${one.app})`))];
        throw new Error(['No new OTP came to this number.',
          problem && `The problem "${problem}" is on for it. Use test_problem with "normal" to turn it off.`,
          messages.some(({ id }) => given.has(id)) && 'Older OTPs were already returned. Send a new one on the page.',
          other.length && `Other numbers got messages: ${other.join(', ')}.`,
          'Did the page really send it? Look for an error on the page and in the terminal of the project.'].filter(Boolean).join(' '));
      }
      await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY));
    }
  },
  async read_messages({ phone_number: to, app: only }) {
    return { messages: (await read(to, only)).messages.slice(0, 20) };
  },
  async test_problem({ phone_number: to, problem }) {
    if (!PROBLEMS.includes(problem)) throw new Error(`The problem must be one of: ${PROBLEMS.join(', ')}.`);
    await ask('/problem', { method: 'POST', body: JSON.stringify({ to, problem: problem === 'normal' ? null : problem }) });
    return { phone_number: to, problem };
  },
};

/** Returns the answer to one request. An error with a code is a mistake in the request itself. */
async function answer({ method, params = {} }, stopped) {
  const asked = params._meta?.['io.modelcontextprotocol/protocolVersion'];
  if (asked && asked !== VERSION) throw Object.assign(new Error('Unsupported protocol version'), { code: -32022, data: { supported: [VERSION], requested: asked } });
  const fixed = { ttlMs: 3_600_000, cacheScope: 'public' };
  switch (method) {
    case 'server/discover': return { supportedVersions: [VERSION], capabilities: { tools: {} }, instructions, ...fixed };
    case 'initialize': return { protocolVersion: OLD_VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : OLD_VERSIONS[0], capabilities: { tools: {} }, serverInfo, instructions };
    case 'ping': return {};
    case 'tools/list': return { tools, ...fixed };
    case 'tools/call': {
      if (!Object.hasOwn(run, params.name)) throw Object.assign(new Error(`Unknown tool: ${params.name}`), { code: -32602 });
      try {
        const result = await run[params.name](params.arguments ?? {}, stopped);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false };
      } catch (error) {
        return { content: [{ type: 'text', text: error.message }], isError: true };
      }
    }
    default: throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

/** Runs until the AI tool closes the connection. Only MCP messages may go to the standard output. */
export async function serve() {
  const say = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const open = new Map(); // request id -> how to stop it
  const handle = async (line) => {
    let request;
    try { request = JSON.parse(line); } catch { return say({ id: null, error: { code: -32700, message: 'Parse error' } }); }
    if (typeof request?.method !== 'string') return say({ id: request?.id ?? null, error: { code: -32600, message: 'Invalid Request' } });
    if (request.method === 'notifications/cancelled') return open.get(request.params?.requestId)?.abort();
    if (request.id === undefined) return; // other notifications need no answer
    const stop = new AbortController();
    open.set(request.id, stop);
    const message = await answer(request, stop.signal).then(
      (result) => ({ result: { resultType: 'complete', ...result, _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } } }),
      ({ code = -32603, message, data }) => ({ error: { code, message, ...(data && { data }) } }),
    );
    open.delete(request.id);
    if (!stop.signal.aborted) say({ id: request.id, ...message });
  };
  for await (const line of createInterface({ input: process.stdin })) if (line.trim()) handle(line);
}
