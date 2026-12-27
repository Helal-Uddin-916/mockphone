// Checks "Test a problem" and the delivery reports of Twilio.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import { after, before, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isOnThisComputer, sendReports, sign } from '../src/services/twilio-reports.js';
import { waitForOtp } from '../src/test.cjs';
import { stop } from './stop.js';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const pause = (time) => new Promise((resolve) => setTimeout(resolve, time));
const until = async (check, time = 3000) => {
  for (const end = Date.now() + time; Date.now() < end && !check();) await pause(20);
};

let child;
let phone;
let output = '';
let receiver; // plays the project that gets the reports
const reports = []; // { path, signature, fields, time }
before(async () => {
  child = spawn(process.execPath, [file('../src/cli.js'), process.execPath, file('./app.js')], { env: { ...process.env, MOCKPHONE_PORT: '4730', TWILIO_AUTH_TOKEN: '' } });
  child.stdout.on('data', (data) => { output += data; });
  await until(() => /APP_PORT/.test(output), 10_000);
  phone = `http://127.0.0.1:${output.match(/localhost:(\d+)/)[1]}`;
  receiver = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    reports.push({ path: req.url, signature: req.headers['x-twilio-signature'], fields: Object.fromEntries(new URLSearchParams(body)), time: Date.now() });
    if (req.url === '/redirect') res.writeHead(307, { Location: '/redirected' });
    res.end();
  });
  await new Promise((resolve) => receiver.listen(0, 'localhost', resolve));
});
after(() => {
  stop(child);
  receiver.close();
});

let last = 9100000000;
const newNumber = () => `+91${++last}`;
const address = (path) => `http://localhost:${receiver.address().port}${path}`;
const service = async (host, path, form, headers = {}) => {
  const response = await fetch(`${phone}/service/${host}${path}`, { method: 'POST', headers: { Authorization: `Basic ${btoa('ACtest:my-token')}`, ...headers }, body: new URLSearchParams(form) });
  return { status: response.status, body: await response.json() };
};
const send = (To, more, headers) => service('api.twilio.com', '/2010-04-01/Accounts/ACtest/Messages.json', { To, From: '+15005550006', Body: 'Your OTP is 482913', ...more }, headers);
const choose = (to, problem) => fetch(`${phone}/problem`, { method: 'POST', body: JSON.stringify({ to, problem }) });
const received = async (to) => (await fetch(`${phone}/messages?to=${to}`)).json();
const reportsOf = (path) => reports.filter((report) => report.path === path);
const short = (list) => list.map(({ fields }) => [fields.MessageStatus, fields.ErrorCode]);

test('a late OTP really arrives after 10 seconds, and so does its report', { timeout: 20_000 }, async () => {
  const to = newNumber();
  await choose(to, 'late');
  const start = Date.now();
  const { status, body } = await send(to, { StatusCallback: address('/late') });
  assert.deepEqual([status, body.status], [201, 'queued']); // the same answer as always
  assert.ok(Date.now() - start < 1000);
  await pause(9000);
  assert.equal((await received(to)).length, 0);
  assert.deepEqual(short(reportsOf('/late')), [['sent', undefined]]);
  await until(() => reportsOf('/late').length === 2);
  const [message] = await received(to);
  assert.ok(message.time - start >= 9900 && message.time - start < 11_500, String(message.time - start));
  assert.deepEqual(short(reportsOf('/late')), [['sent', undefined], ['delivered', undefined]]);
  assert.ok(reportsOf('/late')[1].time >= message.time);
});

test('normally the reports are "sent" and "delivered", signed and with the right fields', async () => {
  const to = newNumber();
  const { body } = await send(to, { StatusCallback: address('/normal?a=1&b=2') });
  await until(() => reportsOf('/normal?a=1&b=2').length === 2);
  const [sent, delivered] = reportsOf('/normal?a=1&b=2');
  assert.deepEqual(sent.fields, { AccountSid: 'ACtest', From: '+15005550006', MessageSid: body.sid, MessageStatus: 'sent', SmsSid: body.sid, SmsStatus: 'sent', To: to });
  assert.equal(delivered.fields.MessageStatus, 'delivered');
  assert.match(delivered.fields.RawDlrDoneDate, /^\d{10}$/);
  for (const report of [sent, delivered]) assert.equal(report.signature, sign('my-token', address(report.path), report.fields));
});

for (const [problem, smsError, whatsappReports] of [['lost', '30008', [['sent', undefined], ['undelivered', '63024']]], ['off', '30003', [['sent', undefined]]]]) {
  test(`problem "${problem}": nothing arrives, the answer is normal, and the report has the right error`, async () => {
    const to = newNumber();
    await choose(to, problem);
    const { status, body } = await send(to, { StatusCallback: address(`/${problem}`) });
    assert.deepEqual([status, body.status, body.error_code], [201, 'queued', null]);
    await send(`whatsapp:${to}`, { From: 'whatsapp:+14155238886', StatusCallback: address(`/${problem}-whatsapp`) });
    await pause(1200);
    assert.deepEqual(short(reportsOf(`/${problem}`)), [['sent', undefined], ['undelivered', smsError]]);
    assert.deepEqual(short(reportsOf(`/${problem}-whatsapp`)), whatsappReports);
    assert.equal((await received(to)).length, 0);
  });
}

test('a problem works for every service, only for its own number, and can be turned off', async () => {
  const [to, other] = [newNumber(), newNumber()];
  assert.equal((await choose(to, 'lost')).status, 204);
  assert.equal((await service('verify.twilio.com', '/v2/Services/VAx/Verifications', { To: to, Channel: 'sms' })).body.status, 'pending');
  const whatsapp = await fetch(`${phone}/service/graph.facebook.com/v21.0/1/messages`, { method: 'POST', body: JSON.stringify({ to, type: 'text', text: { body: 'Hi' } }) });
  assert.equal(whatsapp.status, 200);
  await send(other);
  assert.deepEqual([(await received(to)).length, (await received(other)).length], [0, 1]);
  await choose(to, null);
  await send(to);
  assert.equal((await received(to)).length, 1); // only the new one
});

test('problem "swapped": the first OTP waits until the next one, and then comes after it, and so does its report', async () => {
  const to = newNumber();
  await choose(to, 'swapped');
  await send(to, { Body: 'Your OTP is 111111', StatusCallback: address('/swapped') });
  await pause(700);
  assert.equal((await received(to)).length, 0);
  assert.deepEqual(short(reportsOf('/swapped')), [['sent', undefined]]);
  const start = Date.now();
  await send(to, { Body: 'Your OTP is 222222' });
  assert.deepEqual((await received(to)).map(({ code }) => code), ['222222']);
  await until(() => reportsOf('/swapped').length === 2, 5000);
  const [last, first] = await received(to);
  assert.deepEqual([last.code, first.code], ['111111', '222222']);
  assert.ok(last.time - start >= 2900 && last.time - start < 4000, String(last.time - start));
  assert.equal(reportsOf('/swapped')[1].fields.MessageStatus, 'delivered');
});

test('problem "swapped": a waiting message is not lost when you turn it off', async () => {
  const to = newNumber();
  await choose(to, 'swapped');
  await send(to);
  await choose(to, 'swapped'); // choosing it again changes nothing
  await pause(50);
  assert.equal((await received(to)).length, 0);
  await choose(to, null);
  await pause(50);
  assert.equal((await received(to)).length, 1);
  await send(to);
  assert.equal((await received(to)).length, 2);
});

test('problem "refused": every service answers with its own error, and nothing arrives', async () => {
  const to = newNumber();
  const msg91 = async (path) => {
    const response = await fetch(`${phone}/service/control.msg91.com/api/v5/${path}&mobile=${to.slice(1)}`, { method: path.includes('retry') ? 'GET' : 'POST', headers: { authkey: 'k' } });
    return { status: response.status, body: await response.json() };
  };
  const whatsapp = async () => {
    const response = await fetch(`${phone}/service/graph.facebook.com/v21.0/1/messages`, { method: 'POST', body: JSON.stringify({ to, type: 'text', text: { body: 'Your OTP is 123456' } }) });
    return { status: response.status, body: await response.json() };
  };
  await msg91('otp?template_id=x');
  await choose(to, 'refused');
  const sms = await send(to, { StatusCallback: address('/refused') });
  assert.deepEqual([sms.status, sms.body.code, sms.body.message], [429, 20429, 'Too Many Requests']);
  const verify = await service('verify.twilio.com', '/v2/Services/VAx/Verifications', { To: to, Channel: 'sms' });
  assert.deepEqual([verify.status, verify.body.code], [429, 60203]);
  assert.deepEqual([(await whatsapp()).body.error.code, (await whatsapp()).status], [131056, 400]);
  assert.deepEqual((await msg91('otp/retry?retrytype=text&authkey=k')).body, { type: 'error', message: 'OTP retry count maxed out' });
  assert.equal((await received(to)).length, 1, 'only the message from before');
  // MSG91 does not document an error for a new OTP, so it arrives, and the terminal says it.
  assert.equal((await msg91('otp?template_id=x')).body.type, 'success');
  assert.equal((await received(to)).length, 2);
  await until(() => /"Too many requests" does nothing here, because MSG91/.test(output));
  assert.match(output, /"Too many requests" does nothing here, because MSG91/);
  await choose(to, null);
  assert.equal((await send(to)).status, 201);
  assert.equal(reportsOf('/refused').length, 0);
});

test('a wrong problem or number is refused', async () => {
  assert.equal((await choose(newNumber(), 'explode')).status, 400);
  assert.equal((await choose('123', 'late')).status, 400);
  assert.equal((await fetch(`${phone}/problem`, { method: 'POST', body: 'no json' })).status, 400);
});

test('waitForOtp says that a problem is on', async () => {
  const to = newNumber();
  await choose(to, 'off');
  await assert.rejects(waitForOtp(to, { port: Number(new URL(phone).port), timeout: 100 }), /"Test a problem" is on for this number: the phone is switched off/);
});

test('with a Messaging Service the answer is "accepted" and there is a "queued" report', async () => {
  const { body } = await send(newNumber(), { MessagingServiceSid: 'MGtest', StatusCallback: address('/service') });
  assert.equal(body.status, 'accepted');
  await until(() => reportsOf('/service').length === 3);
  assert.deepEqual(short(reportsOf('/service')).map(([status]) => status), ['queued', 'sent', 'delivered']);
});

test('only localhost and 127.0.0.1 count as this computer', () => {
  for (const yes of ['http://localhost/a', 'http://localhost:3000/a?b=c', 'https://127.0.0.1:8443/a']) assert.equal(isOnThisComputer(yes), true, yes);
  for (const no of ['https://www.myshop.example/a', 'http://localhost.myshop.example/', 'http://myshop.example/localhost', 'http://localhost@myshop.example/', 'http://127.0.0.1.myshop.example/', 'http://192.168.1.5/', 'http://169.254.169.254/', 'ftp://localhost/', 'localhost:3000', '']) assert.equal(isOnThisComputer(no), false, no);
});

test('a report to a public address is never sent', async (t) => {
  const calls = [];
  for (const module of [http, https]) mock.method(module, 'request', (...args) => { calls.push(args); throw new Error('a real call'); });
  const lines = [];
  mock.method(console, 'log', (line) => lines.push(line));
  t.after(() => mock.restoreAll());
  for (const url of ['https://www.myshop.example/status', 'http://localhost@myshop.example/', 'http://192.168.1.5/status']) {
    for (const problem of [null, 'late', 'lost', 'off']) await sendReports({ address: url, app: 'sms', fields: {}, outcome: { problem, wait: 0 } });
  }
  assert.equal(calls.length, 0);
  assert.match(lines[0], /no delivery report was sent to https:\/\/www\.myshop\.example\/status, because it is not on this computer/);
  // The check above would notice a call: with localhost there is one.
  await sendReports({ address: 'http://localhost:1/', app: 'whatsapp', fields: {}, outcome: { problem: 'off' } });
  assert.equal(calls.length, 1);
});

test('a public address also gets nothing in a real run, and the message still arrives', async () => {
  const to = newNumber();
  assert.equal((await send(to, { StatusCallback: 'https://www.myshop.example/status' })).status, 201);
  await until(() => /myshop\.example\/status, because it is not on this computer/.test(output));
  assert.match(output, /no delivery report was sent to https:\/\/www\.myshop\.example/);
  assert.equal((await received(to)).length, 1);
});

test('a report never follows a redirect', async () => {
  await send(newNumber(), { StatusCallback: address('/redirect') });
  await until(() => reportsOf('/redirect').length === 2);
  await pause(100);
  assert.equal(reportsOf('/redirected').length, 0);
});

test('a broken address gets the same error as Twilio', async () => {
  for (const wrong of ['localhost:3000/status', '/status', 'http://my_shop.example/', `http://localhost/${'a'.repeat(4000)}`]) {
    const { status, body } = await send(newNumber(), { StatusCallback: wrong });
    assert.deepEqual([status, body.code], [400, 21609], wrong.slice(0, 40));
  }
});

test('with an API key the terminal explains the signature', async () => {
  await send(newNumber(), { StatusCallback: address('/key') }, { Authorization: `Basic ${btoa('SKtest:secret')}` });
  await until(() => reportsOf('/key').length === 2);
  assert.match(output, /uses a Twilio API key.*TWILIO_AUTH_TOKEN/);
});

test("the signature is the same as the one from Twilio's own library", () => {
  // Made with getExpectedTwilioSignature from twilio 6.4.1.
  assert.equal(sign('12345', 'https://example.com/myapp?foo=1&bar=2', { To: '+18005551212', From: '+14158675309', MessageStatus: 'sent', Name: 'é ü' }), 'iZ8aYUm/GcXY/OnkKKYg7jr83M8=');
});
