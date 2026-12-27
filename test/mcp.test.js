// Checks "mockphone mcp", which lets AI coding tools read the phone.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stop } from './stop.js';

const file = (name) => fileURLToPath(new URL(name, import.meta.url));
let project;
let port;
let ai;
const children = [];
function connect(phonePort) {
  const child = spawn(process.execPath, [file('../src/cli.js'), 'mcp'], { env: { ...process.env, MOCKPHONE_PORT: String(phonePort) }, stdio: ['pipe', 'pipe', 'inherit'] });
  children.push(child);
  const waiting = new Map();
  const lines = [];
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line); // every line must be a message
    lines.push(message);
    waiting.get(message.id)?.(message);
  });
  let last = 0;
  const write = (text) => child.stdin.write(`${text}\n`);
  const ask = (method, params, id = ++last) => new Promise((resolve) => { waiting.set(id, resolve); write(JSON.stringify({ jsonrpc: '2.0', id, method, params })); });
  const use = async (name, args) => {
    const { result } = await ask('tools/call', { name, arguments: args });
    const [{ text }] = result.content;
    return result.isError ? { error: text } : JSON.parse(text);
  };
  return { child, ask, use, write, waiting, lines };
}
const sms = (to, text) => fetch(`http://127.0.0.1:${port}/service/api.twilio.com/2010-04-01/Accounts/AC1/Messages.json`, { method: 'POST', body: new URLSearchParams({ To: to, From: '+15005550006', Body: text }) });

before(async () => {
  project = spawn(process.execPath, [file('../src/cli.js'), process.execPath, file('./app.js')], { env: { ...process.env, MOCKPHONE_PORT: '4790' } });
  let output = '';
  await new Promise((resolve, reject) => {
    project.stdout.on('data', (data) => {
      output += data;
      if (output.includes('APP_PORT=')) resolve();
    });
    project.once('exit', () => reject(new Error(output)));
  });
  port = Number(output.match(/localhost:(\d+)/)[1]);
  ai = connect(port);
});
after(() => {
  for (const child of children) child.kill();
  return stop(project);
});

test('AI tools: old and new ones can connect', async () => {
  const old = (await ai.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result;
  assert.deepEqual([old.protocolVersion, old.capabilities, old.serverInfo.name], ['2025-06-18', { tools: {} }, 'mockphone']);
  assert.equal((await ai.ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
  const found = (await ai.ask('server/discover', { _meta })).result;
  assert.deepEqual([found.resultType, found.supportedVersions], ['complete', ['2026-07-28']]);
  assert.deepEqual((await ai.ask('tools/list', { _meta })).result.tools.map(({ name }) => name), ['get_otp', 'read_messages', 'test_problem']);
  const { error } = await ai.ask('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } });
  assert.deepEqual([error.code, error.data], [-32022, { supported: ['2026-07-28'], requested: '1900-01-01' }]);
});

test('AI tools: get_otp finds an OTP that already came, waits for the next one, and never gives one twice', async () => {
  await sms('+919876500001', 'Your OTP is 111111');
  assert.equal((await ai.use('get_otp', { phone_number: '+919876500001' })).otp, '111111');
  const next = ai.use('get_otp', { phone_number: '+919876500001', wait_seconds: 10 });
  setTimeout(() => sms('+919876500001', 'Your OTP is 222222'), 300);
  assert.equal((await next).otp, '222222');
  await sms('+919876500001', 'Your OTP is 333333');
  await sms('+919876500001', 'Your OTP is 444444');
  assert.equal((await ai.use('get_otp', { phone_number: '+919876500001' })).otp, '444444');
  assert.match((await ai.use('get_otp', { phone_number: '+919876500001', wait_seconds: 0 })).error, /Older OTPs were already returned/);
});

test('AI tools: a problem can be tested, and an empty phone explains what to check', async () => {
  assert.deepEqual(await ai.use('test_problem', { phone_number: '+919876500002', problem: 'lost' }), { phone_number: '+919876500002', problem: 'lost' });
  await sms('+919876500002', 'Your OTP is 555555');
  await sms('+919876500003', 'Your OTP is 666666');
  const { error } = await ai.use('get_otp', { phone_number: '+919876500002', wait_seconds: 0 });
  assert.match(error, /The problem "lost" is on/);
  assert.match(error, /Other numbers got messages: .*\+919876500003 \(sms\)/);
  await ai.use('test_problem', { phone_number: '+919876500002', problem: 'normal' });
  await sms('+919876500002', 'Hello');
  assert.equal((await ai.use('read_messages', { phone_number: '+919876500002' })).messages[0].text, 'Hello');
});

test('AI tools: mistakes have a clear answer, and the connection stays open', async () => {
  assert.match((await ai.use('get_otp', {})).error, /needs a phone_number/);
  assert.match((await ai.use('get_otp', { phone_number: '12' })).error, /is not a phone number/);
  assert.match((await ai.use('test_problem', { phone_number: '+919876500002', problem: 'x' })).error, /must be one of: normal, late, lost, off, swapped, refused/);
  assert.equal((await ai.ask('tools/call', { name: 'toString' })).error.code, -32602);
  assert.equal((await ai.ask('nothing')).error.code, -32601);
  const broken = new Promise((resolve) => ai.waiting.set(null, resolve));
  ai.write('{broken');
  assert.equal((await broken).error.code, -32700);
  assert.match((await connect(4799).use('get_otp', { phone_number: '+919876500001' })).error, /MockPhone is not running on http:\/\/127\.0\.0\.1:4799/);
});

test('AI tools: a stopped request gets no answer, and it ends when the AI tool closes', async () => {
  ai.ask('tools/call', { name: 'get_otp', arguments: { phone_number: '+919876500009', wait_seconds: 30 } }, 'stop-me');
  ai.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'stop-me' } }));
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.ok(!ai.lines.some(({ id }) => id === 'stop-me'));
  const closed = new Promise((resolve) => ai.child.on('exit', resolve));
  ai.child.stdin.end();
  assert.equal(await closed, 0);
});
