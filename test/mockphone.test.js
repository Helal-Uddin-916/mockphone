import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stop } from './stop.js';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));

function start(env = {}) {
  const child = spawn(process.execPath, [file('../src/cli.js'), process.execPath, file('./app.js')], { env: { ...process.env, MOCKPHONE_PORT: '4700', ...env } });
  let output = '';
  const ready = new Promise((resolve, reject) => {
    child.stdout.on('data', (data) => {
      output += data;
      const app = output.match(/APP_PORT=(\d+)/)?.[1];
      if (app) resolve({ app: Number(app), phone: Number(output.match(/localhost:(\d+)/)?.[1]), output });
    });
    child.once('exit', () => reject(new Error(`It stopped too early: ${output}`)));
  });
  return { ready, stop: () => stop(child) };
}

let run;
let ports;
before(async () => {
  run = start();
  ports = await run.ready;
});
after(() => run.stop());

const send = async (service, data, path) => (await fetch(`http://localhost:${ports.app}/send`, { method: 'POST', body: JSON.stringify({ service, data, path }) })).json();
const page = (host) => new Promise((resolve) => {
  http.get({ port: ports.app, path: '/', headers: { Host: host } }, async (response) => {
    let body = '';
    for await (const chunk of response) body += chunk;
    resolve(body);
  });
});
async function messages() {
  const stream = new AbortController();
  const response = await fetch(`http://127.0.0.1:${ports.phone}/events`, { signal: stream.signal });
  const { value } = await response.body.getReader().read();
  stream.abort(); // this address stays open for new messages, so close it
  return JSON.parse(new TextDecoder().decode(value).replace(/^data: /, '')).all;
}

test('an SMS sent with Twilio lands on the virtual phone', async () => {
  const { status, body } = await send('twilio', { To: '+919876543210', From: '+15005550006', Body: 'Your OTP is 482913' });
  assert.equal(status, 201);
  assert.match(body.sid, /^SM[0-9a-f]{32}$/);
  assert.equal(body.status, 'queued');
  const last = (await messages()).at(-1);
  assert.deepEqual([last.app, last.to, last.text], ['sms', '+919876543210', 'Your OTP is 482913']);
});

test('a WhatsApp login template lands on the virtual phone', async () => {
  const { status, body } = await send('whatsapp', { messaging_product: 'whatsapp', to: '919876543210', type: 'template', template: { name: 'login', components: [{ type: 'body', parameters: [{ type: 'text', text: '730158' }] }] } });
  assert.equal(status, 200);
  assert.match(body.messages[0].id, /^wamid\./);
  const last = (await messages()).at(-1);
  assert.deepEqual([last.app, last.text], ['whatsapp', '730158 is your verification code.']);
});

test('WhatsApp through Twilio and plain WhatsApp text also work', async () => {
  assert.equal((await send('twilio', { To: 'whatsapp:+919876543210', From: 'whatsapp:+14155238886', Body: 'Hello from Twilio' })).status, 201);
  assert.equal((await send('whatsapp', { messaging_product: 'whatsapp', to: '919876543210', type: 'text', text: { body: 'Hello from WhatsApp' } })).status, 200);
  assert.deepEqual((await messages()).slice(-2).map((message) => [message.app, message.text]), [['whatsapp', 'Hello from Twilio'], ['whatsapp', 'Hello from WhatsApp']]);
});

test('a wrong number gets the same error as Twilio', async () => {
  const { status, body } = await send('twilio', { To: '+9112345', From: '+15005550006', Body: 'Hi' });
  assert.equal(status, 400);
  assert.equal(body.code, 21211);
});

test('a call that is not copied yet fails with a clear message', async () => {
  const { status, body } = await send('twilio', { To: '1' }, '/2010-04-01/Accounts/ACtest/Calls.json');
  assert.equal(status, 501);
  assert.match(body.message, /does not copy this yet/);
});

test('the phone is added only to pages opened on this computer', async () => {
  assert.match(await page('localhost:3000'), /mockphone\.js/);
  assert.doesNotMatch(await page('www.myshop.example'), /mockphone\.js/);
});

test('other websites cannot read the messages', async () => {
  const response = await fetch(`http://127.0.0.1:${ports.phone}/events`, { headers: { Origin: 'https://other-site.example' } });
  assert.equal(response.status, 403);
});

test('it is off on a live website', async () => {
  const live = start({ NODE_ENV: 'production' });
  const { app, output } = await live.ready;
  const body = await (await fetch(`http://localhost:${app}/`)).text();
  live.stop();
  assert.match(output, /MockPhone is off/);
  assert.doesNotMatch(body, /mockphone\.js/);
});
