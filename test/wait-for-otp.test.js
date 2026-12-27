// Checks what automatic tests use: the address with the messages, and waitForOtp.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { waitForOtp } from 'mockphone/test';
import { stop } from './stop.js';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
let child;
let app;
let port;
before(async () => {
  child = spawn(process.execPath, [file('../src/cli.js'), process.execPath, file('./app.js')], { env: { ...process.env, MOCKPHONE_PORT: '4770' } });
  let output = '';
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (data) => {
      output += data;
      app = output.match(/APP_PORT=(\d+)/)?.[1];
      if (app) resolve();
    });
    child.once('exit', () => reject(new Error(output)));
  });
  port = Number(output.match(/localhost:(\d+)/)[1]);
});
after(() => stop(child));

let last = 9000000000;
const newNumber = () => `+91${++last}`; // every test has its own number
const post = (data) => fetch(`http://localhost:${app}/send`, { method: 'POST', body: JSON.stringify(data) });
const sms = (To, Body) => post({ service: 'twilio', data: { To, From: '+15005550006', Body } });
const whatsapp = (to, body) => post({ service: 'whatsapp', data: { to, type: 'text', text: { body } } });
const pause = (time) => new Promise((resolve) => setTimeout(resolve, time));
const get = (path, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path, headers }, async (response) => {
    let body = '';
    for await (const chunk of response) body += chunk;
    resolve({ status: response.statusCode, body: JSON.parse(body) });
  }).on('error', reject);
});

test('the messages can be read as JSON, newest first, for one number and one app', async () => {
  const to = newNumber();
  await sms(to, 'Your OTP is 111111');
  await whatsapp(to, 'Your OTP is 222222');
  await sms(to, 'Welcome!');
  await sms(newNumber(), 'Your OTP is 999999');
  const { status, body } = await get(`/messages?to=${to}`);
  assert.equal(status, 200);
  assert.deepEqual(body.map((message) => [message.app, message.to, message.code]), [['sms', to, null], ['whatsapp', to, '222222'], ['sms', to, '111111']]);
  assert.deepEqual((await get(`/messages?to=${to}&app=whatsapp`)).body.map((message) => message.code), ['222222']);
  assert.ok((await get('/messages')).body.length >= 4);
});

test('the + in the address may be written as + or as %2B, for every country', async () => {
  await sms('+4512345678', 'Your OTP is 333333'); // 10 digits, but not Indian
  for (const to of ['+4512345678', '%2B4512345678']) assert.equal((await get(`/messages?to=${to}`)).body[0].code, '333333');
  assert.equal((await get('/messages?to=4512345678')).body.length, 0);
});

test('a wrong number or app gets a clear answer', async () => {
  assert.match((await get('/messages?to=123')).body.message, /not a phone number/);
  assert.match((await get('/messages?app=pigeon')).body.message, /Use sms or whatsapp/);
});

test('other websites cannot read this address', async () => {
  assert.equal((await get('/messages', { Origin: 'https://other-site.example' })).status, 403);
  assert.equal((await get('/messages', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await get('/messages', { Host: 'other-site.example' })).status, 403);
});

test('waitForOtp gets the OTP and not the price of a payment', async () => {
  const to = newNumber();
  const start = Date.now() - 1;
  await sms(to, 'Your OTP for a payment of Rs 2500 is 482913');
  assert.equal(await waitForOtp(to, { port, after: start }), '482913');
});

test('waitForOtp waits for a new OTP and never returns the old one', async () => {
  const to = newNumber();
  await sms(to, 'Your OTP is 111111');
  await pause(5);
  const waiting = waitForOtp(to, { port });
  await pause(300);
  await sms(to, 'Your OTP is 222222');
  assert.equal(await waiting, '222222');
});

test('with a start time it also finds an OTP that came before the call', async () => {
  const to = newNumber();
  await sms(to, 'Your OTP is 111111');
  await pause(5);
  const start = Date.now();
  await pause(5);
  await sms(to, 'Your OTP is 222222');
  await pause(50);
  assert.equal(await waitForOtp(to, { port, after: start }), '222222');
  assert.equal(await waitForOtp(to, { port, after: new Date(start) }), '222222');
});

test('it can wait for one app only, and skips messages without a code', async () => {
  const to = newNumber();
  const after = Date.now() - 1;
  await whatsapp(to, 'Your OTP is 333333');
  await sms(to, 'Your OTP is 444444');
  await sms(to, 'Welcome!');
  assert.equal(await waitForOtp(to, { port, after, app: 'whatsapp' }), '333333');
  assert.equal(await waitForOtp(to, { port, after }), '444444');
});

test('the port can also come from MOCKPHONE_PORT, and require works too', async () => {
  const to = newNumber();
  const old = process.env.MOCKPHONE_PORT;
  process.env.MOCKPHONE_PORT = String(port);
  try {
    const waiting = createRequire(import.meta.url)('mockphone/test').waitForOtp(to);
    await pause(5);
    await sms(to, 'Your OTP is 555555');
    assert.equal(await waiting, '555555');
  } finally {
    if (old === undefined) delete process.env.MOCKPHONE_PORT;
    else process.env.MOCKPHONE_PORT = old;
  }
});

test('if no OTP comes, the error says what to check', async () => {
  const to = newNumber();
  const fail = (options, number = to) => waitForOtp(number, { port, timeout: 200, ...options }).then(() => assert.fail('it must fail'), (error) => error.message);
  assert.match(await fail(), /No new OTP came to \+91\d+ in 0\.2 seconds[^]*Did your test really send the message/);
  await sms(to, 'Your OTP is 111111');
  await pause(5);
  assert.match(await fail(), /came 0\.\d seconds before you started waiting[^]*after: start/);
  const after = Date.now() - 1;
  const other = newNumber();
  await sms(other, 'Your OTP is 222222');
  const message = await fail({ after }, newNumber());
  assert.ok(message.includes(`New messages came to: ${other} (sms)`), message);
  const third = newNumber();
  await sms(third, 'Welcome!');
  assert.match(await fail({ after }, third), /no code with 4 to 8 digits/);
  assert.match(await fail({}, '123'), /not a phone number/);
  assert.match(await fail({ port: 4799 }), /not running[^]*npx mockphone npm run dev/);
  assert.match(await fail({ port: Number(app) }), /is not MockPhone/);
});
