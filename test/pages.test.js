// Checks that the phone gets onto pages, and that nobody else can reach it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isFromThisComputer, rulesAllowPhone } from '../src/pages.js';
import { stop } from './stop.js';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const wait = async (check) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  return check();
};

function start(env = {}) {
  const child = spawn(process.execPath, [file('../src/cli.js'), process.execPath, file('./app.js')], { env: { ...process.env, MOCKPHONE_PORT: '4750', ...env } });
  const run = { output: '', stop: () => stop(child) };
  child.stdout.on('data', (data) => { run.output += data; });
  run.ready = wait(() => run.output.match(/APP_PORT=(\d+)/)?.[1]).then((port) => { run.port = Number(port); });
  return run;
}

let run;
before(async () => {
  run = start();
  await run.ready;
});
after(() => run.stop());

/** Asks for an address like a browser does. With whole: false it does not wait for the end of the answer. */
const get = (path, { headers = {}, host = 'localhost', port = run.port, method = 'GET', whole = true } = {}) => new Promise((resolve, reject) => {
  const request = http.request({ host, port, path, method, headers: { Host: 'localhost:3000', ...headers } }, async (response) => {
    let body = '';
    if (!whole) return resolve({ status: response.statusCode, response, request });
    for await (const chunk of response) body += chunk;
    resolve({ status: response.statusCode, headers: response.headers, body });
  });
  request.on('error', reject);
  request.end();
});
const asPage = { 'Sec-Fetch-Dest': 'document', Accept: 'text/html', 'Accept-Encoding': 'gzip, br' };

test('a page that is normally compressed gets the phone', async () => {
  const { headers, body } = await get('/compressed', { headers: asPage });
  assert.equal(headers['content-encoding'], undefined);
  assert.match(body, /<script src="\/__mockphone\/mockphone\.js"/);
});

test('a page gets the whole phone, however the server writes its headers', async () => {
  // Every page is opened twice, because a server can use the same headers again.
  for (const path of ['/object', '/list', '/pairs', '/hono', '/object', '/list', '/pairs']) {
    const { headers, body } = await get(path, { headers: asPage });
    assert.match(body, /^<h1>Test page<\/h1>\n<script src="\/__mockphone\/mockphone\.js" defer><\/script>\n$/, path);
    if (headers['content-length']) assert.equal(Number(headers['content-length']), body.length, path);
  }
});

test('a page the browser remembers is loaded again, with the phone', async () => {
  const { status, body } = await get('/remembered', { headers: { ...asPage, 'If-None-Match': '"old"' } });
  assert.equal(status, 200);
  assert.match(body, /mockphone\.js/);
});

test('images and data stay compressed', async () => {
  const { body } = await get('/encoding', { headers: { 'Sec-Fetch-Dest': 'empty', 'Accept-Encoding': 'gzip, br' } });
  assert.equal(body, 'encoding: gzip, br');
});

test("the phone's files come through the website's own address", async () => {
  const script = await get('/__mockphone/mockphone.js');
  assert.equal(script.status, 200);
  assert.match(script.headers['content-type'], /javascript/);
  assert.equal((await get('/__mockphone/clear', { method: 'POST', headers: { Origin: 'http://localhost:3000' } })).status, 204);
});

test("other websites cannot use the phone's files on your website's address", async () => {
  assert.equal((await get('/__mockphone/events', { headers: { Origin: 'https://other-site.example' } })).status, 403);
  assert.equal((await get('/__mockphone/clear', { method: 'POST', headers: { Origin: 'https://other-site.example' } })).status, 403);
  // Not opened on localhost: the website answers by itself, MockPhone does nothing.
  assert.equal((await get('/__mockphone/events', { headers: { Host: 'www.myshop.example' } })).body, '<h1>Test page</h1>');
});

test('other websites cannot turn on a problem', async () => {
  assert.equal((await get('/__mockphone/problem', { method: 'POST', headers: { Origin: 'https://other-site.example' } })).status, 403);
});

test('only the files of the phone can be reached there', async () => {
  for (const path of ['messages', 'service/api.twilio.com/x', '../service/x', '', 'mockphone.js/x']) assert.equal((await get(`/__mockphone/${path}`)).status, 403);
});

const wifi = Object.values(os.networkInterfaces()).flat().find((item) => item.family === 'IPv4' && !item.internal)?.address;
test('another computer that pretends to be localhost cannot read the messages', { skip: !wifi && 'this computer has no network' }, async () => {
  assert.equal((await get('/__mockphone/events', { host: wifi })).status, 403);
});

test('a tunnel or another network address is not this computer', () => {
  const req = (remoteAddress, headers = {}) => ({ headers: { host: 'localhost:3000', ...headers }, socket: { remoteAddress } });
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(isFromThisComputer(req(address)), true);
  for (const address of ['192.168.1.5', '::ffff:192.168.1.5', undefined]) assert.equal(isFromThisComputer(req(address)), false);
  assert.equal(isFromThisComputer(req('127.0.0.1', { 'x-forwarded-host': 'abc.tunnel.example' })), false);
  assert.equal(isFromThisComputer(req('127.0.0.1', { 'x-forwarded-host': 'localhost:3000' })), true);
});

test("the phone's address does nothing on a live website", async () => {
  const live = start({ NODE_ENV: 'production' });
  await live.ready;
  const { body } = await get('/__mockphone/events', { port: live.port });
  live.stop();
  assert.equal(body, '<h1>Test page</h1>');
});

test('a page with normal security rules gets the phone', async () => {
  assert.match((await get('/helmet', { headers: asPage })).body, /mockphone\.js/);
});

test('a page with very strict rules has no phone, and the terminal says it once', async () => {
  assert.doesNotMatch((await get('/strict', { headers: asPage })).body, /mockphone\.js/);
  await get('/strict', { headers: asPage });
  const line = /security rules of \/strict do not allow the phone.*http:\/\/localhost:\d+/g;
  await wait(() => run.output.match(line));
  assert.equal(run.output.match(line).length, 1);
});

test('security rules are read like a browser reads them', () => {
  const allowed = (rules) => rulesAllowPhone(rules, 'localhost:3000');
  for (const rules of [undefined, "img-src 'none'", "default-src 'self'", "script-src 'self' 'nonce-abc'", 'script-src http://localhost:3000', 'script-src localhost:*', "default-src 'none'; script-src 'self'; connect-src 'self'", 'script-src *']) assert.equal(allowed(rules), true, rules);
  for (const rules of ["script-src 'none'", "script-src 'nonce-abc'", "script-src 'self' 'nonce-abc' 'strict-dynamic'", "default-src 'self'; connect-src https://api.example.com", 'script-src https://cdn.example.com', "script-src 'self'; script-src-elem 'nonce-abc'", "require-trusted-types-for 'script'", ["script-src 'self'", "script-src 'nonce-abc'"]]) assert.equal(allowed(rules), false, String(rules));
});

test('an open phone does not stop the website from closing', async () => {
  const other = start({ MOCKPHONE_PORT: '4760' });
  await other.ready;
  const { status, response, request } = await get('/__mockphone/events', { port: other.port, whole: false });
  assert.equal(status, 200);
  response.on('error', () => {}); // it is cut off on purpose
  request.on('error', () => {});
  response.resume();
  await get('/close', { port: other.port, headers: { Connection: 'close' } });
  const closed = await wait(() => /APP_CLOSED/.test(other.output));
  other.stop();
  assert.ok(closed);
});
