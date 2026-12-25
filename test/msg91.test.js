// Checks the rules of MSG91. Every answer here is from its documentation: https://docs.msg91.com/otp
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { msg91 } from '../src/services/msg91.js';

const terminal = [];
mock.method(console, 'log', (line) => terminal.push(line));
let phone;
let number = 919200000000;
let mobile;
beforeEach(() => {
  phone = [];
  terminal.length = 0;
  mobile = String(++number); // every test has its own number
});

function call(method, path, query = {}, { body = '', headers = { authkey: 'my-key' } } = {}) {
  const answer = {};
  const res = { writeHead: (status) => { answer.status = status; }, end: (text) => { answer.body = JSON.parse(text); } };
  const url = `/service/control.msg91.com/api/v5/${path}?${new URLSearchParams(query)}`;
  msg91({ method, url, headers }, res, `/api/v5/${path}`, body, (message) => phone.push(message));
  return answer;
}
const send = (query, more) => call('POST', 'otp', { template_id: 'my-template', mobile, ...query }, more);
const verify = (otp, query, more) => call('GET', 'otp/verify', { otp, mobile, ...query }, more);
const retry = (query, more) => call('GET', 'otp/retry', { mobile, retrytype: 'text', authkey: 'my-key', ...query }, { headers: {}, ...more });
const flow = (data, more) => call('POST', 'flow', {}, { body: JSON.stringify(data), ...more });
const code = () => phone.at(-1).code;
const wrong = () => (code() === '1111' ? '2222' : '1111');
const error = (message, status = 200) => ({ status, body: { type: 'error', message } });

test('sending puts a 4-digit OTP on the phone, but never in the answer', () => {
  const { status, body } = send();
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body), ['type', 'request_id']);
  assert.equal(body.type, 'success');
  assert.match(body.request_id, /^[0-9a-f]{24}$/);
  assert.match(code(), /^\d{4}$/);
  assert.deepEqual([phone[0].app, phone[0].to, phone[0].text], ['sms', `+${mobile}`, `Your OTP is ${code()}.`]);
});

test('the right OTP is accepted, and works only once', () => {
  send();
  assert.deepEqual(verify(code()), { status: 200, body: { type: 'success', message: 'OTP verified success' } });
  assert.equal(verify(code()).body.type, 'error');
});

test('a wrong OTP has status 200 and type "error", and the right one still works after it', () => {
  send();
  assert.deepEqual(verify(wrong()), error('OTP not match'));
  assert.equal(verify(code()).body.type, 'success');
});

test('an OTP that was never sent is not accepted', () => {
  assert.equal(verify('1234').body.type, 'error');
});

test('an OTP works for 15 minutes', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  send();
  const first = code();
  mock.timers.tick(15 * 60_000 - 1);
  assert.deepEqual(verify(wrong()), error('OTP not match'));
  mock.timers.tick(1);
  assert.deepEqual(verify(first), error('OTP expired'));
  send();
  mock.timers.tick(14 * 60_000);
  assert.equal(verify(code()).body.type, 'success');
  mock.timers.reset();
});

test('otp_expiry and otp_length change the rules, inside the limits of MSG91', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  send({ otp_expiry: '1', otp_length: '9' });
  assert.match(code(), /^\d{9}$/);
  mock.timers.tick(60_000);
  assert.deepEqual(verify(code()), error('OTP expired'));
  mock.timers.reset();
  assert.equal(terminal.length, 0);
  send({ otp_length: '12' });
  assert.match(code(), /^\d{9}$/);
  assert.match(terminal[0], /otp_length=12 is not allowed by MSG91. It must be from 4 to 9/);
});

test('your own OTP and values are used', () => {
  send({ otp: '482913' }, { body: JSON.stringify({ name: 'Asha' }) });
  assert.deepEqual([phone[0].text, code()], ['Your OTP is 482913. (name: Asha)', '482913']);
  assert.equal(verify('482913').body.type, 'success');
});

test('sending again gives the same OTP, 2 times at most', () => {
  send();
  const first = code();
  for (let i = 0; i < 2; i++) assert.deepEqual(retry(), { status: 200, body: { type: 'success', message: 'retry send successfully' } });
  assert.deepEqual(retry(), error('OTP retry count maxed out'));
  assert.deepEqual(phone.map((message) => message.code), [first, first, first]);
  assert.equal(verify(first).body.type, 'success');
});

test('sending again needs a first OTP', () => {
  assert.deepEqual(retry(), error('No OTP request found to retryotp'));
});

test('sending again by voice call is not copied yet, and that is what MSG91 does without retrytype', () => {
  send();
  for (const retrytype of ['voice', '']) {
    const { status, body } = retry({ retrytype });
    assert.equal(status, 501);
    assert.match(body.message, /retrytype=text/);
  }
});

test('without an auth key the answers are the same as in the documentation', () => {
  const none = { headers: {} };
  assert.deepEqual(send({}, none), error('Auth Key missing', 401));
  const invalid = { status: 401, body: { code: '201', type: 'error', message: 'Invalid authkey' } };
  assert.deepEqual(verify('1234', {}, none), invalid);
  assert.deepEqual(call('GET', 'otp/retry', { mobile, retrytype: 'text' }, none), invalid);
  assert.equal(send({ authkey: 'my-key' }, none).body.type, 'success'); // the key may also be in the address
  assert.equal(phone.length, 1);
});

test('a missing or wrong number and a missing template are errors', () => {
  for (const wrongNumber of ['', '12345', '9112345', 'hello']) assert.deepEqual(send({ mobile: wrongNumber }), error('Please enter atleast one number to send sms.'), wrongNumber);
  assert.deepEqual(send({ template_id: '' }), error('The provided flow ID or template ID is invalid.'));
  assert.deepEqual(verify('1234', { mobile: '' }), error('Mobile no. empty or not numeric'));
  assert.deepEqual(retry({ mobile: 'hello' }), error('Mobile number empty or not numeric'));
  assert.equal(phone.length, 0);
});

test('numbers from other countries work, and 10 digits are Indian with a reminder', () => {
  send({ mobile: '15558675310' });
  send({ mobile: '+447400123456' });
  assert.equal(terminal.length, 0);
  send({ mobile: '9876543210' });
  assert.deepEqual(phone.map(({ to }) => to), ['+15558675310', '+447400123456', '+919876543210']);
  assert.match(terminal[0], /real MSG91 needs the country code\. Use 919876543210$/);
});

test('a Flow SMS goes to every number, with its own values', () => {
  const { status, body } = flow({ template_id: 'my-flow', recipients: [{ mobiles: '919876543210', order: '12345', otp: '482913' }, { mobiles: '15558675310', name: 'Asha' }] });
  assert.equal(status, 200);
  assert.equal(body.type, 'success');
  assert.match(body.message, /^[0-9a-f]{24}$/);
  assert.deepEqual(phone.map((message) => [message.to, message.text, message.code]), [
    ['+919876543210', 'Template "my-flow"\norder: 12345\notp: 482913', '482913'],
    ['+15558675310', 'Template "my-flow"\nname: Asha', null],
  ]);
});

test('a Flow SMS with a mistake is an error', () => {
  assert.deepEqual(flow({ recipients: [{ mobiles: mobile }] }), error('The provided flow ID or template ID is invalid.'));
  assert.equal(flow({ template_id: 'a', recipients: [{ mobiles: '123' }] }).body.type, 'error');
  assert.equal(flow({ template_id: 'a' }).body.type, 'error');
  assert.equal(flow({ template_id: 'a', recipients: [{ mobiles: mobile }] }, { headers: {} }).status, 401);
  assert.equal(flow({ template_id: 'a', schtime: '2030-01-31 14:30:00', recipients: [{ mobiles: mobile }] }).status, 501);
  assert.equal(phone.length, 0);
});

test('other MSG91 calls fail with a clear message', () => {
  const { status, body } = call('POST', 'email/send');
  assert.equal(status, 501);
  assert.match(body.message, /does not copy this yet: POST MSG91 \/api\/v5\/email\/send/);
});
