// Checks the rules of Twilio Verify one by one. The clock is moved by the test, so nobody waits 10 minutes.
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { twilioVerify } from '../src/services/twilio-verify.js';

mock.method(console, 'log', () => {});
let phone;
let number = 9000000000;
let to;
beforeEach(() => {
  phone = [];
  to = `+91${++number}`; // every test has its own number
});

const call = (method, path, form = {}) => {
  const answer = {};
  const res = { writeHead: (status) => { answer.status = status; }, end: (body) => { answer.body = JSON.parse(body); } };
  twilioVerify({ method, headers: { authorization: `Basic ${Buffer.from('ACmine:token').toString('base64')}` } }, res, `/v2/Services/VAshop/${path}`, new URLSearchParams(form).toString(), (message) => phone.push(message));
  return answer;
};
const send = (form = {}) => call('POST', 'Verifications', { To: to, Channel: 'sms', ...form });
const check = (Code, form = { To: to }) => call('POST', 'VerificationCheck', { Code, ...form });
const code = () => phone.at(-1).text.match(/\d{6}/)[0];
const wrong = () => (code() === '111111' ? '222222' : '111111');

test('sending puts the code on the phone, but never in the answer', () => {
  const { status, body } = send();
  assert.equal(status, 201);
  assert.match(body.sid, /^VE[0-9a-f]{32}$/);
  assert.deepEqual([body.status, body.valid, body.channel, body.account_sid, body.service_sid, body.to], ['pending', false, 'sms', 'ACmine', 'VAshop', to]);
  assert.match(phone[0].text, /^Your verification code is: \d{6}$/);
  assert.ok(!JSON.stringify(body).includes(code()));
});

test('the right code is approved, and works only once', () => {
  send();
  const { status, body } = check(code());
  assert.deepEqual([status, body.status, body.valid], [201, 'approved', true]);
  const again = check(code());
  assert.deepEqual([again.status, again.body.code], [404, 20404]);
});

test('a wrong code is not an error, the status stays pending', () => {
  send();
  const { status, body } = check(wrong());
  assert.deepEqual([status, body.status, body.valid], [201, 'pending', false]);
  assert.equal(check(code()).body.status, 'approved');
});

test('the 6th check is refused, even with the right code', () => {
  send();
  for (let i = 0; i < 5; i++) assert.equal(check(wrong()).status, 201);
  const sixth = check(code());
  assert.deepEqual([sixth.status, sixth.body.code, sixth.body.message], [429, 60202, 'Max check attempts reached']);
});

test('sending again keeps the same code, also on WhatsApp, and the 6th send is refused', () => {
  const first = send();
  const firstCode = code();
  const second = send({ Channel: 'whatsapp' });
  assert.equal(second.body.sid, first.body.sid);
  assert.deepEqual([phone.at(-1).app, code()], ['whatsapp', firstCode]);
  assert.equal(second.body.send_code_attempts.length, 2);
  for (let i = 0; i < 3; i++) assert.equal(send().status, 201);
  const sixth = send();
  assert.deepEqual([sixth.status, sixth.body.code], [429, 60203]);
});

test('a code stops working after 10 minutes, and then a new one is made', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { body } = send();
  const old = code();
  mock.timers.tick(10 * 60_000 - 1);
  assert.equal(check(wrong()).status, 201);
  mock.timers.tick(1);
  assert.equal(check(old).status, 404);
  assert.notEqual(send().body.sid, body.sid);
  mock.timers.reset();
});

test('a canceled code cannot be used, and the next send makes a new one', () => {
  const { body } = send();
  assert.equal(call('POST', `Verifications/${body.sid}`, { Status: 'canceled' }).body.status, 'canceled');
  assert.equal(check(code()).status, 404);
  assert.equal(call('GET', `Verifications/${body.sid}`).body.status, 'canceled');
  assert.notEqual(send().body.sid, body.sid);
});

test('it can be checked and opened by its SID or by the phone number', () => {
  const { body } = send();
  assert.equal(call('GET', `Verifications/${body.sid}`).body.status, 'pending');
  assert.equal(call('GET', `Verifications/${encodeURIComponent(to)}`).body.sid, body.sid);
  assert.equal(check(code(), { VerificationSid: body.sid }).body.status, 'approved');
  assert.equal(call('GET', `Verifications/${body.sid}`).status, 404);
});

test('your own code and shop name are used', () => {
  send({ CustomCode: '4821', CustomFriendlyName: 'MyShop' });
  assert.equal(phone[0].text, 'Your MyShop verification code is: 4821');
  assert.equal(check('4821').body.status, 'approved');
});

test('wrong numbers and channels get the same error code as Twilio', () => {
  assert.deepEqual([send({ To: '+9112345' }).status, send({ To: '+9112345' }).body.code], [400, 60200]);
  assert.equal(send({ Channel: 'pigeon' }).body.code, 60200);
  assert.equal(send({ Channel: 'call' }).status, 501); // real, but not copied yet
  assert.equal(phone.length, 0);
});

test('two numbers never share a code', () => {
  send();
  const mine = code();
  const other = `+91${++number}`;
  send({ To: other, CustomCode: mine === '555555' ? '666666' : '555555' });
  assert.equal(check(mine, { To: other }).body.status, 'pending');
  assert.equal(check(mine).body.status, 'approved');
});
