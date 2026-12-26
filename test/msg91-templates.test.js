// Checks the MSG91 templates from the config file: the real text on the phone, and mistakes that would stop the real SMS.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { readConfig } from '../src/config.js';
import { fillTemplate, msg91With } from '../src/services/msg91.js';

const templates = { login: 'Your MyShop OTP is ##OTP##. Valid for ##minutes## minutes.', order: 'Hi ##name##, order ##id## is on its way.' };
function start(own = templates) {
  const service = msg91With(own);
  const phone = [];
  const call = (method, url, body = {}) => {
    const answer = {};
    const res = { writeHead: (status) => { answer.status = status; }, end: (text) => { answer.body = JSON.parse(text); } };
    service({ method, url, headers: { authkey: 'k' } }, res, url.split('?')[0], JSON.stringify(body), (message) => phone.push(message));
    return [answer.status, answer.body.type];
  };
  return { call, phone };
}

test('MSG91 templates: the phone shows the real text, also when it is sent again', () => {
  const { call, phone } = start();
  assert.deepEqual(call('POST', '/api/v5/otp?template_id=login&mobile=919876543210', { minutes: 15 }), [200, 'success']);
  call('GET', '/api/v5/otp/retry?mobile=919876543210&retrytype=text');
  assert.equal(phone.length, 2);
  for (const { text, code, realText, note } of phone) assert.deepEqual([text, realText, note], [`Your MyShop OTP is ${code}. Valid for 15 minutes.`, true, undefined]);
  call('POST', '/api/v5/flow', { template_id: 'order', recipients: [{ mobiles: '919876543211', name: 'Asha', id: 77 }] });
  assert.equal(phone[2].text, 'Hi Asha, order 77 is on its way.');
});

test('MSG91 templates: a wrong value has a note, but the answer stays "success" like in the real MSG91', () => {
  const { call, phone } = start();
  assert.deepEqual(call('POST', '/api/v5/otp?template_id=login&mobile=919876543212', { Minutes: 15 }), [200, 'success']);
  assert.match(phone[0].text, /Valid for ##minutes## minutes/);
  assert.match(phone[0].note, /The real SMS may not arrive\. ##minutes## got no value\. Your code sends "Minutes", but capital and small letters must be the same\./);
});

test('MSG91 templates: every kind of mistake is explained', () => {
  const note = (text, values) => fillTemplate(text, values).note;
  assert.match(note('##a##', { b: 1, c: 2 }), /##a## got no value\. Your code sends: b, c\./);
  assert.match(note('##a##', {}), /Your code sends: nothing\./);
  assert.match(note('##a##', { a: '' }), /##a## got an empty value/);
  assert.match(note('##a##', { a: 'x'.repeat(41) }), /a has 41 characters, but MSG91 allows 40/);
  assert.equal(note('##a##', { a: 'x'.repeat(40) }), null);
  assert.equal(note('##a## ##a##', {}).match(/got no value/g).length, 1, 'said once');
  assert.equal(note('##a##', { a: 0, more: 1 }), null);
  assert.match(note('##toString##', {}), /got no value/);
  assert.equal(fillTemplate('##a##', { a: "$& $1 ##b##" }).text, '$& $1 ##b##');
});

test('MSG91 templates: a template that is not in the file still works, with a simple text', () => {
  const { call, phone } = start();
  call('POST', '/api/v5/otp?template_id=other&mobile=919876543213');
  assert.match(phone[0].text, /^Your OTP is \d{4}\.$/);
  assert.equal(phone[0].realText, undefined);
});

test('MSG91 templates: a mistake in the config file has a clear message', async () => {
  const folders = [];
  after(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });
  const read = (text) => {
    folders.push(mkdtempSync(path.join(os.tmpdir(), 'mockphone-msg91-')));
    writeFileSync(path.join(folders.at(-1), 'mockphone.config.mjs'), `export default ${text};`);
    return readConfig(folders.at(-1));
  };
  assert.deepEqual((await read("{ msg91: { templates: { a: '##OTP##' } } }")).map(({ host }) => host), ['control.msg91.com', 'api.msg91.com']);
  assert.equal((await read("{ msg91: { templates: {} }, openwaOtp: { url: 'https://otp.shop.example' }, services: [{ host: 'api.sms.example', handle() {} }] }")).length, 4);
  await assert.rejects(read('{ msg91: {} }'), /msg91 needs "templates"/);
  await assert.rejects(read("{ msg91: { templates: { a: 5 } } }"), /template "a" needs a text/);
  await assert.rejects(read("{ msg91: { templates: { a: 'OTP {#var#}' } } }"), /Copy the text from MSG91/);
});
