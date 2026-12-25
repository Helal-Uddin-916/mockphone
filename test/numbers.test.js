// Checks phone numbers from different countries, with Twilio messages, Twilio Verify and WhatsApp.
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { fullNumber } from '../src/services/shared.js';
import { twilioMessages } from '../src/services/twilio-messages.js';
import { twilioVerify } from '../src/services/twilio-verify.js';
import { whatsapp } from '../src/services/whatsapp.js';

let phone;
let terminal;
beforeEach(() => {
  phone = [];
  terminal = [];
});
mock.method(console, 'log', (line) => terminal.push(line));

function call(service, path, body) {
  const answer = {};
  const res = { writeHead: (status) => { answer.status = status; }, end: (text) => { answer.body = JSON.parse(text); } };
  service({ method: 'POST', headers: {} }, res, path, body, (message) => phone.push(message));
  return answer;
}
const form = (fields) => new URLSearchParams(fields).toString();
const message = (To) => call(twilioMessages, '/2010-04-01/Accounts/ACtest/Messages.json', form({ To, From: '+15005550006', Body: 'Your OTP is 482913' }));
const verify = (To) => call(twilioVerify, '/v2/Services/VAnumbers/Verifications', form({ To, Channel: 'sms' }));
const verifyCheck = (To, Code) => call(twilioVerify, '/v2/Services/VAnumbers/VerificationCheck', form({ To, Code }));
const cloud = (to) => call(whatsapp, '/v21.0/123/messages', JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: 'Hello' } }));

const countries = { India: '+919876543210', 'the US': '+15558675310', 'the UK': '+447400123456', 'the United Arab Emirates': '+971501234567' };
for (const [country, number] of Object.entries(countries)) {
  test(`a number from ${country} works with Twilio messages`, () => {
    const { status, body } = message(number);
    assert.deepEqual([status, body.to, phone[0].to], [201, number, number]);
    assert.equal(message(`whatsapp:${number}`).status, 201);
    assert.deepEqual([phone[1].app, phone[1].to], ['whatsapp', number]);
  });

  test(`a number from ${country} works with Twilio Verify`, () => {
    assert.equal(verify(number).status, 201);
    assert.equal(phone[0].to, number);
    assert.equal(verifyCheck(number, phone[0].text.match(/\d{6}/)[0]).body.status, 'approved');
  });

  test(`a number from ${country} works with WhatsApp, with and without the +`, () => {
    for (const to of [number, number.slice(1)]) {
      const { status, body } = cloud(to);
      assert.deepEqual([status, body.contacts[0].input, body.contacts[0].wa_id], [200, to, number.slice(1)]);
      assert.equal(phone.at(-1).to, number);
    }
  });
}

test('any 10 digits is an Indian number, with or without +91', () => {
  for (const typed of ['9876543210', '98765 43210', '+919876543210', '+91 98765-43210', '919876543210']) assert.equal(fullNumber(typed), '+919876543210', typed);
  assert.equal(fullNumber('5558675310'), '+915558675310');
  assert.equal(fullNumber('9112345678'), '+919112345678'); // it starts with 91, but it is 10 digits
});

test('two countries never share a phone, even when the last 10 digits are the same', () => {
  message('5558675310');
  message('+15558675310');
  assert.deepEqual(phone.map(({ to }) => to), ['+915558675310', '+15558675310']);
  // The same for codes: the US code does not work for the Indian number.
  verify('5558675310');
  assert.equal(verifyCheck('+15558675310', phone.at(-1).text.match(/\d{6}/)[0]).status, 404);
});

test('a number with + is never seen as an Indian number, unless it starts with +91', () => {
  assert.equal(fullNumber('+4512345678'), '+4512345678'); // Denmark: 10 digits in total
});

test('from 8 to 15 digits work with a country code', () => {
  assert.equal(fullNumber('+1234567'), null);
  assert.equal(fullNumber('+12345678'), '+12345678');
  assert.equal(fullNumber('+123456789012345'), '+123456789012345');
  assert.equal(fullNumber('+1234567890123456'), null);
});

test('wrong numbers get the same error code as the real services', () => {
  const wrong = ['12345', '+91987654321', '+9198765432101', '+9112345678', '+0123456789', 'hello', '++15558675310', '1+5558675310'];
  for (const to of wrong) {
    assert.deepEqual([message(to).status, message(to).body.code], [400, 21211], to);
    assert.deepEqual([verify(to).status, verify(to).body.code], [400, 60200], to);
    assert.deepEqual([cloud(to).status, cloud(to).body.error.code], [400, 131009], to);
  }
  // Twilio needs the +. WhatsApp also takes the number without it.
  assert.equal(message('15558675310').body.code, 21211);
  assert.equal(verify('15558675310').body.code, 60200);
  assert.equal(phone.length, 0);
});

test('the terminal reminds you when the + is missing, and only then', () => {
  message('9876543210');
  assert.match(terminal[0], /real Twilio needs the \+ and the country code\. Use \+919876543210$/);
  cloud('15558675310');
  assert.match(terminal[1], /real WhatsApp can put your own country code in front.*Use \+15558675310$/);
  terminal.length = 0;
  for (const send of [message, verify, cloud]) send('+15558675310');
  message('whatsapp:+15558675310');
  assert.deepEqual(terminal, []);
});
