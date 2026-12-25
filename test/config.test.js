// Checks the file mockphone.config.mjs, with a project that uses an SMS company MockPhone does not know.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readConfig } from '../src/config.js';

const folders = [];
after(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });
function project(files) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'mockphone-config-'));
  folders.push(folder);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
  return folder;
}
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const run = (folder, env = {}) => spawnSync(process.execPath, [cli, process.execPath, 'app.mjs'], { cwd: folder, encoding: 'utf8', timeout: 20_000, env: { ...process.env, MOCKPHONE_PORT: '4780', ...env } });

// .example addresses do not exist, so this test can never call anybody.
const config = `export default {
  services: [{
    host: 'api.sms-company.example',
    handle({ method, path, query, headers, body }, deliver) {
      if (path === '/balance') return { body: { left: 7, method, key: headers['x-key'] } };
      if (path === '/get') { deliver({ to: query.mobile, text: query.text, from: 'MYSHOP' }); return { body: 'OK' }; }
      if (path !== '/send') return;
      if (!body.mobile) return { status: 422, body: { error: 'mobile is missing' } };
      deliver({ to: body.mobile, text: body.text, app: body.app, code: body.code });
      return { status: 201, body: { ok: true } };
    },
  }],
};`;

test('an own SMS company works with fetch, http and https, and its messages come to the phone', () => {
  const folder = project({ 'mockphone.config.mjs': config, 'app.mjs': `
    import http from 'node:http'; import https from 'node:https'; import net from 'node:net';
    import { waitForMessage, waitForOtp } from ${JSON.stringify(pathToFileURL(fileURLToPath(new URL('../src/test.cjs', import.meta.url))).href)};
    const say = (name, value) => console.log(name + ' ' + JSON.stringify(value));
    const base = 'https://api.sms-company.example';
    const send = async (body, type = 'application/json') => { const r = await fetch(base + '/send', { method: 'POST', headers: { 'Content-Type': type }, body }); return [r.status, await r.json()]; };
    const get = (module, url) => new Promise((resolve, reject) => module.get(url, { headers: { 'X-Key': 'k' } }, async (r) => { let t = ''; for await (const c of r) t += c; resolve([r.statusCode, t]); }).on('error', reject));
    const after = Date.now() - 1;
    say('json', await send(JSON.stringify({ mobile: '9876543210', text: 'Order 12345: your OTP is 482913', code: 482913 })));
    say('otp', await waitForOtp('9876543210', { after }));
    say('form', await send(new URLSearchParams({ mobile: '+447700900123', text: 'Your order is on its way' }), 'application/x-www-form-urlencoded'));
    const message = await waitForMessage('+447700900123', { after });
    say('message', [message.text, message.from, message.app, message.code, message.parts]);
    say('line', await send(JSON.stringify({ mobile: '9876543211', text: 'Order 12345: your OTP is 482914\\n@myshop.example #482914' })));
    say('lineotp', await waitForOtp('9876543211', { after }));
    say('http', await get(http, 'http://api.sms-company.example/get?mobile=9876543212&text=OTP%201234'));
    say('httpotp', (await waitForMessage('9876543212', { after })).from);
    say('https', await get(https, base + '/balance'));
    say('refused', await send('{}'));
    say('unknown', (await fetch(base + '/other')).status);
    say('badnumber', (await send(JSON.stringify({ mobile: '12', text: 'x' })))[0]);
    net.connect(80, 'api.sms-company.example').on('error', (error) => { say('missed', error.code); process.exit(); });
  ` });
  const { stdout, stderr } = run(folder);
  const said = Object.fromEntries(stdout.split('\n').map((line) => line.match(/^(\w+) (.*)$/)).filter(Boolean).map(([, name, value]) => [name, value]));
  const wanted = {
    json: [201, { ok: true }], otp: '482913', form: [201, { ok: true }], message: ['Your order is on its way', 'api.sms-company.example', 'sms', null, 1],
    line: [201, { ok: true }], lineotp: '482914', http: [200, 'OK'], httpotp: 'MYSHOP', https: [200, '{"left":7,"method":"GET","key":"k"}'],
    refused: [422, { error: 'mobile is missing' }], unknown: 501, badnumber: 500, missed: 'MOCKPHONE_STOPPED',
  };
  for (const [name, value] of Object.entries(wanted)) assert.equal(said[name], JSON.stringify(value), `${name}\n${stdout}${stderr}`);
  assert.match(stdout, /From your config file: api\.sms-company\.example/);
  assert.match(stderr, /"handle" for api\.sms-company\.example in your config file has an error: "12" is not a phone number/);
});

test('on a live website the config file is not read', () => {
  const folder = project({ 'mockphone.config.mjs': "throw new Error('read')", 'app.mjs': "console.log('started ' + process.env.MOCKPHONE_HOSTS)" });
  const { stdout, stderr } = run(folder, { NODE_ENV: 'production' });
  assert.match(stdout, /started undefined/);
  assert.doesNotMatch(stderr, /read/);
});

test('a mistake in the file stops MockPhone with a clear message', async () => {
  const { status, stderr, stdout } = run(project({ 'mockphone.config.mjs': 'export default {', 'app.mjs': "console.log('started')" }));
  assert.equal(status, 1);
  assert.match(stderr, /There is a mistake in mockphone\.config\.mjs/);
  assert.doesNotMatch(stdout, /started/);
  const service = (host, handle = '() => {}') => `export default { services: [{ host: ${JSON.stringify(host)}, handle: ${handle} }] };`;
  for (const [text, message] of [
    ['export default {};', /it needs "export default/],
    [service('https://api.example.com/send'), /is not a host/],
    [service('127.0.0.1'), /is this computer/],
    [service('api.twilio.com'), /already copies api\.twilio\.com/],
    [service('api.shop.example', '5'), /needs a function "handle"/],
    ["const one = { host: 'a.example', handle() {} }; export default { services: [one, one] };", /is there twice/],
  ]) await assert.rejects(readConfig(project({ 'mockphone.config.js': text, 'package.json': '{"type":"module"}' })), message);
  assert.deepEqual(await readConfig(project({})), []);
});
