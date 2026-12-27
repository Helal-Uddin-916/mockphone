import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autofillLine, findCode, smsParts } from '../src/text.js';

test('a normal SMS has 160 characters, and longer ones have parts of 153', () => {
  // The numbers are from https://www.twilio.com/docs/glossary/what-sms-character-limit
  for (const [length, parts] of [[1, 1], [160, 1], [161, 2], [306, 2], [307, 3], [459, 3], [460, 4]]) assert.deepEqual(smsParts('a'.repeat(length)), { parts, because: null }, String(length));
  assert.deepEqual(smsParts('é£ñ\n@'.repeat(32)), { parts: 1, because: null });
});

test('some characters count as two, and are never cut', () => {
  assert.equal(smsParts('€'.repeat(80)).parts, 1);
  assert.equal(smsParts('€'.repeat(81)).parts, 2);
  // 153 has room for 76 of them, not 76 and a half.
  assert.equal(smsParts('€'.repeat(152)).parts, 2);
  assert.equal(smsParts('€'.repeat(153)).parts, 3);
});

test('one other character makes the SMS shorter: 70, and then parts of 67', () => {
  assert.deepEqual(smsParts('₹'.padEnd(70, 'a')), { parts: 1, because: '₹' });
  assert.deepEqual(smsParts('Pay ₹'.padEnd(71, 'a')), { parts: 2, because: '₹' });
  assert.equal(smsParts('ह'.repeat(134)).parts, 2);
  assert.equal(smsParts('ह'.repeat(135)).parts, 3);
  assert.deepEqual(smsParts('😀'.repeat(35)), { parts: 1, because: '😀' });
  assert.equal(smsParts('😀'.repeat(66)).parts, 2); // 33 in each part, because an emoji needs two places
  assert.equal(smsParts('😀'.repeat(67)).parts, 3);
});

test('the autofill line is read like in the rules', () => {
  // The examples are from https://wicg.github.io/sms-one-time-codes/
  const right = { host: 'example.com', code: '747723' };
  for (const text of ['747723 is your ExampleCo authentication code.\n\n@example.com #747723', '747723 is your code.\r\n@example.com #747723', '@example.com #747723 @ecommerce.example', '@example.com #747723 %future']) assert.deepEqual(autofillLine(text), right, text);
  for (const text of ['something @example.com #747723', '#747723 @ecommerce.example @example.com', '@example.com code #747723', '@example.com #747723\nThank you', '@example.com  #747723', '@example.com #747723\n']) assert.deepEqual(autofillLine(text), { wrong: true }, text);
  for (const text of ['Your OTP is 482913', 'Mail help@example.com', 'Order #1234 is ready', '']) assert.equal(autofillLine(text), null, text);
});

test('the OTP is found next to a word like "OTP", and a price or card number is not taken', () => {
  const texts = {
    'Your OTP is 482913': '482913',
    'Your OTP for a payment of Rs 2500 is 482913': '482913',
    'Rs.2500 at MyShop. OTP 482913': '482913',
    'Rs. 2500.00: OTP is 482913': '482913',
    '₹2500 OTP 482913': '482913',
    'INR 12500 OTP 482913': '482913',
    '$1500 code 482913': '482913',
    'Pay 2500 INR, OTP 482913': '482913',
    'OTP is 482913 for Rs 2500': '482913',
    'OTP 482913 Rs 2500': '482913',
    '482913 is the OTP for a transaction of INR 9876.90 with your card XX0000': '482913',
    'Card ending 4321, OTP 482913': '482913',
    'Your OTP for the card ending 4321 is 4829': '4829',
    'Card ending 4321: 4829 is your OTP': '4829',
    'Card 4321 is blocked, use code 482913': '482913',
    'Order 77120451 OTP 482913': '482913',
    '4829 is your OTP. Reference code: 77120451': '4829',
    'OTP: 4829, ref 77120451': '4829',
    'Use 4829 to pay for order 77120': '4829',
    '4829 for order 482913, but without the word': '482913', // the longest one, because nothing else helps
    'G-412157 is your Google verification code.': '412157',
    'WhatsApp code 507-240': '507240',
    '123 456 is your MyShop code': '123456',
    'Your verification code is 823 815': '823815',
    'Your code is 333222. Call 388-941-4444': '333222',
    'Call 98765 432 108': '98765',
    'Paid Rs 2500. Thanks': null,
    'Hello 123': null,
    '': null,
  };
  for (const [text, code] of Object.entries(texts)) assert.equal(findCode(text), code, text);
});

test('a very long text does not make it slow', () => {
  const start = Date.now();
  for (const part of ['1', '1,', 'code ', 'use ', '123 ', 'rs ']) findCode(part.repeat(4096 / part.length));
  assert.ok(Date.now() - start < 500, `${Date.now() - start} ms`);
});
