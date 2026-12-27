// Checks the copy of OpenWA-OTP. The right answers are in its code, see the links in src/services/openwa-otp.js.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readConfig } from '../src/config.js';
import { openwaOtp } from '../src/services/openwa-otp.js';

const folders = [];
after(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });
function project(files) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'mockphone-openwa-'));
  folders.push(folder);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
  return folder;
}

/** Calls the copy directly. Returns the status, the answer and the messages that went to the phone. */
function start(settings) {
  const service = openwaOtp(settings);
  const phone = [];
  const call = (action, body, { headers = { 'x-api-key': 'k' }, address = `/api/v1/apps/my-app/${action}-otp`, method = 'POST', type = 'application/json' } = {}) => {
    const answer = {};
    const res = { writeHead: (status) => { answer.status = status; }, end: (text) => { answer.body = JSON.parse(text); } };
    service({ method, url: address, headers: { 'content-type': type, ...headers } }, res, address, JSON.stringify(body), (message) => phone.push(message));
    return [answer.status, answer.body];
  };
  return { call, phone };
}
const phone = '919876543210';

test('OpenWA-OTP: sending puts the OTP on the phone, but never in the answer', () => {
  const { call, phone: messages } = start();
  const [status, { messageId, ...body }] = call('send', { phone: '98765 43210' });
  assert.deepEqual([status, body], [200, { ok: true, app: 'my-app', message: 'OTP sent to +919876543210 on WhatsApp.', expiresIn: 300 }]);
  const [{ app, to, code, text }] = messages;
  assert.deepEqual([app, to], ['whatsapp', '+919876543210']);
  assert.match(code, /^\d{6}$/);
  assert.ok(text.includes(code) && !JSON.stringify([messageId, body]).includes(code));
});

test('OpenWA-OTP: the right OTP works once, and spaces in it are fine', () => {
  const { call, phone: messages } = start();
  call('send', { phone });
  const { code } = messages[0];
  assert.deepEqual(call('verify', { phone, otp: '000000' }), [400, { ok: false, verified: false, error: 'Invalid OTP.', attemptsLeft: 4 }]);
  assert.deepEqual(call('verify', { phone: '+91 98765 43210', otp: `${code.slice(0, 3)} ${code.slice(3)}` }), [200, { ok: true, app: 'my-app', verified: true, message: 'OTP verified successfully.' }]);
  assert.deepEqual(call('verify', { phone, otp: code }), [400, { ok: false, verified: false, error: 'OTP not found or already used.' }]);
});

test('OpenWA-OTP: after 5 wrong tries also the right OTP is refused', () => {
  const { call, phone: messages } = start();
  call('send', { phone });
  for (let left = 4; left >= 0; left--) assert.equal(call('verify', { phone, otp: '1' })[1].attemptsLeft, left);
  assert.deepEqual(call('verify', { phone, otp: messages[0].code }), [429, { ok: false, verified: false, error: 'Too many invalid attempts. Request a new OTP.' }]);
});

test('OpenWA-OTP: a new OTP needs 60 seconds, and an OTP works for 5 minutes', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { call, phone: messages } = start();
  call('send', { phone });
  t.mock.timers.tick(20_000);
  assert.deepEqual(call('send', { phone }), [429, { ok: false, error: 'Please wait 40s before requesting another OTP for this number.', retryAfter: 40 }]);
  t.mock.timers.tick(40_000);
  assert.equal(call('send', { phone })[0], 200);
  assert.equal(messages.length, 2);
  t.mock.timers.tick(300_001);
  assert.deepEqual(call('verify', { phone, otp: messages[1].code }), [400, { ok: false, verified: false, error: 'OTP expired. Request a new one.' }]);
});

test('OpenWA-OTP: the settings change the length, the lifetime and the waiting time', () => {
  const { call, phone: messages } = start({ otpLength: 4, otpTtlSeconds: 600, recipientCooldownSeconds: 0 });
  assert.equal(call('send', { phone })[1].expiresIn, 600);
  assert.equal(call('send', { phone })[0], 200);
  assert.match(messages[1].code, /^\d{4}$/);
});

test('OpenWA-OTP: the API key can come in two ways, and without it nothing works', () => {
  const { call, phone: messages } = start();
  assert.deepEqual(call('send', { phone }, { headers: {} }), [401, { ok: false, error: 'Unauthorized: invalid or missing API key for this endpoint.' }]);
  assert.deepEqual(call('send', { phone }, { headers: {}, address: '/api/v1/send-otp' }), [401, { ok: false, error: 'Unauthorized: invalid or missing x-api-key.' }]);
  assert.equal(messages.length, 0);
  assert.equal(call('send', { phone }, { headers: { authorization: 'Bearer k' }, address: '/api/v1/send-otp' })[0], 200);
  assert.equal(call('verify', { phone, otp: messages[0].code })[0], 200);
});

test('OpenWA-OTP: wrong numbers and missing values are errors, and other calls are not copied', () => {
  const { call } = start();
  const wrong = [400, { ok: false, error: 'Provide a valid mobile number (e.g. 9876543210 or 919876543210).' }];
  for (const value of [undefined, '123', 919876543210, '1234567890123456']) assert.deepEqual(call('send', { phone: value }), wrong);
  assert.deepEqual(call('send', { phone }, { type: 'text/plain' }), wrong);
  assert.deepEqual(call('verify', { phone }), [400, { ok: false, error: 'Phone number and OTP are required.' }]);
  assert.equal(call('send', { phone }, { address: '/api/admin/apps' })[0], 501);
  assert.equal(call('send', { phone }, { method: 'GET' })[0], 501);
});

test('OpenWA-OTP: "Too many requests" has the same answer as its own waiting time', () => {
  const answer = {};
  const res = { writeHead: (status) => { answer.status = status; }, end: (text) => { answer.body = JSON.parse(text); } };
  const deliver = () => assert.fail('nothing may arrive');
  deliver.refuses = () => true;
  openwaOtp({ recipientCooldownSeconds: 0 })({ method: 'POST', url: '/api/v1/apps/a/send-otp', headers: { 'x-api-key': 'k', 'content-type': 'application/json' } }, res, '/api/v1/apps/a/send-otp', JSON.stringify({ phone: '9876543210' }), deliver);
  assert.deepEqual([answer.status, answer.body.retryAfter], [429, 60]);
});

test('OpenWA-OTP on this computer is caught by its port, and other ports are not touched', () => {
  const testFile = JSON.stringify(pathToFileURL(fileURLToPath(new URL('../src/test.cjs', import.meta.url))).href);
  const folder = project({
    'mockphone.config.mjs': "export default { openwaOtp: { url: 'http://localhost:4771', recipientCooldownSeconds: 0 } };",
    'app.mjs': `
      import http from 'node:http'; import net from 'node:net'; import { waitForOtp } from ${testFile};
      const say = (name, value) => console.log(name + ' ' + JSON.stringify(value));
      // If a call is not caught, it ends here, and the test sees it.
      const real = http.createServer((req, res) => { say('REAL', req.url); res.end('{}'); }).listen(4771);
      const other = http.createServer((req, res) => res.end('other')).listen(4775);
      const headers = { 'Content-Type': 'application/json', 'X-Api-Key': 'k' };
      const body = JSON.stringify({ phone: '9876543210' });
      const after = Date.now() - 1;
      const sent = await fetch('http://localhost:4771/api/v1/apps/shop/send-otp', { method: 'POST', headers, body });
      say('fetch', (await sent.json()).app);
      const otp = await waitForOtp('9876543210', { after, app: 'whatsapp' });
      const answer = await new Promise((resolve, reject) => http.request({ host: '127.0.0.1', port: 4771, path: '/api/v1/apps/shop/verify-otp', method: 'POST', headers }, async (r) => { let t = ''; for await (const c of r) t += c; resolve(JSON.parse(t)); }).on('error', reject).end(JSON.stringify({ phone: '9876543210', otp })));
      say('http', answer.verified);
      say('other', [await (await fetch('http://localhost:4775/')).text(), await new Promise((resolve) => http.get('http://127.0.0.1:4775/', (r) => { r.resume(); resolve(r.statusCode); }))]);
      say('raw', await new Promise((resolve) => net.connect(4771).on('error', (e) => resolve(e.code)).on('connect', () => resolve('connected'))));
      say('rawother', await new Promise((resolve) => net.connect(4775).on('error', (e) => resolve(e.code)).on('connect', () => resolve('connected'))));
      process.exit();`,
  });
  const { stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('../src/cli.js', import.meta.url)), process.execPath, 'app.mjs'], { cwd: folder, encoding: 'utf8', timeout: 20_000, env: { ...process.env, MOCKPHONE_PORT: '4771' } });
  const said = stdout.split('\n').filter((line) => /^\w+ ["[t]/.test(line));
  assert.deepEqual(said, ['fetch "shop"', 'http true', 'other ["other",200]', 'raw "MOCKPHONE_STOPPED"', 'rawother "connected"'], stdout + stderr);
  assert.match(stdout, /From your config file: localhost:4771/);
  assert.match(stdout, /own page: http:\/\/localhost:477[2-4]/, 'the phone never takes the port of OpenWA-OTP');
});

test('OpenWA-OTP: a mistake in the settings has a clear message', async () => {
  const read = (text) => readConfig(project({ 'mockphone.config.mjs': `export default ${text};` }));
  assert.deepEqual((await read("{ openwaOtp: { url: 'https://OTP.shop.example' } }")).map(({ host }) => host), ['otp.shop.example']);
  await assert.rejects(read("{ openwaOtp: { url: 'localhost:3001' } }"), /needs a "url" like/);
  await assert.rejects(read("{ openwaOtp: 'http://localhost:3001' }"), /needs a "url" like/);
  await assert.rejects(read("{ openwaOtp: { url: 'http://localhost:3001/api' } }"), /without a path/);
  await assert.rejects(read("{ openwaOtp: { url: 'http://localhost:3001', otpLength: 5 } }"), /otpLength must be 4 or 6/);
  await assert.rejects(read("{ openwaOtp: { url: 'http://localhost:3001', length: 4 } }"), /does not know "length"/);
  await assert.rejects(read("{ openwaOtp: { url: 'https://api.twilio.com' } }"), /already used/);
});
