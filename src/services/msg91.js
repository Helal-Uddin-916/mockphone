// MSG91: sends an OTP, checks it, sends it again, and sends a Flow SMS.
// The rules below follow the documentation: https://docs.msg91.com/otp and https://docs.msg91.com/sms
// Most errors have status 200, and only "type" says that something is wrong. That is how the real MSG91 does it.
import { randomBytes, randomInt } from 'node:crypto';
import { fullNumber, notYet, reply } from './shared.js';

const MINUTE = 60_000;
const MAX_RETRIES = 2;
const MAX_VALUE = 40;
const pending = new Map(); // auth key + phone number -> { code, until, retries, message }

const requestId = () => randomBytes(12).toString('hex');
const good = (res, more) => reply(res, 200, { type: 'success', ...more });
const bad = (res, message) => reply(res, 200, { type: 'error', message });
const wrongKey = (res) => reply(res, 401, { code: '201', type: 'error', message: 'Invalid authkey' });
const noKey = (res) => reply(res, 401, { type: 'error', message: 'Auth Key missing' });
const BAD_TEMPLATE = 'The provided flow ID or template ID is invalid.';
const NO_NUMBER = 'Please enter atleast one number to send sms.';

/** MSG91 wants the country code, and no + is needed. A + in an address arrives here as a space. */
const read = (mobile) => fullNumber(String(mobile ?? '').replace(/^ /, '+'), { plusOptional: true });
function remind(mobile, to) {
  if (/^\d{10}$/.test(String(mobile).trim())) console.log(`  MockPhone: ${mobile} works here, but the real MSG91 needs the country code. Use ${to.slice(1)}`);
}

/** Reads a number setting. Outside the limits it uses the nearest one and says so, because the documentation has no error for it. */
function setting(query, name, normal, min, max) {
  const typed = query.get(name);
  if (!typed) return normal;
  const value = Number.isInteger(Number(typed)) ? Math.min(max, Math.max(min, Number(typed))) : normal;
  if (String(value) !== typed) console.log(`  MockPhone: ${name}=${typed} is not allowed by MSG91. It must be from ${min} to ${max}, so ${value} is used`);
  return value;
}

/**
 * Puts the values into the text of a template. MSG91 answers "success" also when they do not fit, and then the SMS may never arrive.
 * Names are case sensitive: https://docs.msg91.com/sms/send-sms
 * A value has at most 40 characters: https://msg91.com/help/dlt-registration-in-india/error-description-sms-not-matched-with-dlt-template
 */
export function fillTemplate(template, values) {
  const wrong = [];
  const text = template.replace(/##([^#]+)##/g, (whole, name) => {
    const value = Object.hasOwn(values, name) ? String(values[name] ?? '') : '';
    if (value.length > MAX_VALUE) wrong.push(`${name} has ${value.length} characters, but MSG91 allows ${MAX_VALUE}.`);
    if (value) return value;
    const twin = Object.keys(values).find((one) => one !== name && one.toLowerCase() === name.toLowerCase());
    if (twin) wrong.push(`${whole} got no value. Your code sends "${twin}", but capital and small letters must be the same.`);
    else if (Object.hasOwn(values, name)) wrong.push(`${whole} got an empty value.`);
    else wrong.push(`${whole} got no value. Your code sends: ${Object.keys(values).join(', ') || 'nothing'}.`);
    return whole;
  });
  return { text, note: wrong.length ? `The real SMS may not arrive. ${[...new Set(wrong)].join(' ')}` : null };
}

/** The message for the phone: with the real text if the template is in the config file, or else with a simple one. */
function write(templates, id, values, simple) {
  if (!Object.hasOwn(templates, id)) {
    if (Object.keys(templates).length) console.log(`  MockPhone: the MSG91 template "${id}" is not in your config file, so the phone shows a simple text`);
    return { text: simple };
  }
  const { text, note } = fillTemplate(templates[id], values);
  if (note) console.log(`  MockPhone: MSG91 template "${id}": ${note}`);
  return { text, realText: true, ...(note && { note }) };
}

const parse = (body) => {
  try { return JSON.parse(body || '{}') ?? {}; } catch { return {}; }
};

// https://docs.msg91.com/otp/sendotp
function send(res, key, query, body, deliver, templates) {
  if (!key) return noKey(res);
  const mobile = query.get('mobile');
  const to = read(mobile);
  if (!to) return bad(res, NO_NUMBER);
  if (!query.get('template_id')) return bad(res, BAD_TEMPLATE);

  const length = setting(query, 'otp_length', 4, 4, 9);
  const minutes = setting(query, 'otp_expiry', 15, 1, 10_080);
  const code = query.get('otp') || String(randomInt(10 ** length)).padStart(length, '0');
  // The real text is in your MSG91 account. Without the config file, the phone shows a simple one with your values.
  const values = parse(body);
  const list = Object.entries(values).map(([name, value]) => `${name}: ${value}`);
  const message = write(templates, query.get('template_id'), { ...values, OTP: code }, `Your OTP is ${code}.${list.length ? ` (${list.join(', ')})` : ''}`);
  // Not documented: what happens to an older code. Here the newest code counts.
  pending.set(`${key} ${to}`, { code, until: Date.now() + minutes * MINUTE, retries: 0, message });
  remind(mobile, to);
  deliver({ app: 'sms', to, from: 'MSG91', ...message, code });
  good(res, { request_id: requestId() });
}

// https://docs.msg91.com/otp/verify-otp
function verify(res, key, query) {
  if (!key) return wrongKey(res);
  const mobile = query.get('mobile') ?? '';
  if (!/^[+ ]?\d+$/.test(mobile)) return bad(res, 'Mobile no. empty or not numeric');
  const id = `${key} ${read(mobile)}`;
  const one = pending.get(id);
  // Not documented: the message for a number without a code, or for a code that was already used.
  if (!one || query.get('otp') !== one.code) return bad(res, 'OTP not match');
  if (Date.now() >= one.until) return bad(res, 'OTP expired');
  pending.delete(id); // a code works once
  good(res, { message: 'OTP verified success' });
}

// https://docs.msg91.com/otp/resend-otp
function retry(req, res, key, query, deliver) {
  if (!key) return wrongKey(res);
  const mobile = query.get('mobile') ?? '';
  if (!/^[+ ]?\d+$/.test(mobile)) return bad(res, 'Mobile number empty or not numeric');
  // Without retrytype=text, MSG91 calls the phone and reads the code aloud.
  if (query.get('retrytype') !== 'text') return notYet(req, res, 'MSG91 OTP by voice call. Add retrytype=text to send an SMS');
  const to = read(mobile);
  const one = pending.get(`${key} ${to}`);
  if (!one || Date.now() >= one.until) return bad(res, 'No OTP request found to retryotp');
  // Only sending again has a documented limit: https://msg91.com/help/all-about-the-429-rate-limit-error
  if (one.retries >= MAX_RETRIES || deliver.refuses?.({ app: 'sms', to })) return bad(res, 'OTP retry count maxed out');
  one.retries += 1;
  deliver({ app: 'sms', to, from: 'MSG91', ...one.message, code: one.code });
  good(res, { message: 'retry send successfully' });
}

// https://docs.msg91.com/sms/send-sms
function flow(req, res, key, body, deliver, templates) {
  if (!key) return noKey(res);
  const data = parse(body);
  if (!data.template_id) return bad(res, BAD_TEMPLATE);
  if (data.schtime) return notYet(req, res, 'MSG91 SMS for a later time (schtime)');
  const ready = [];
  for (const { mobiles, ...values } of Array.isArray(data.recipients) ? data.recipients : []) {
    const to = read(mobiles);
    if (to) ready.push({ mobiles, to, values });
    else console.log(`  MockPhone: "${mobiles}" is not a phone number, so it gets no SMS`);
  }
  if (!ready.length) return bad(res, NO_NUMBER);
  for (const { mobiles, to, values } of ready) {
    remind(mobiles, to);
    const list = Object.entries(values).map(([name, value]) => [name, String(value)]);
    // The OTP is the value that looks like one. A name like "otp" or "code" wins.
    const codes = list.filter(([, value]) => /^\d{4,9}$/.test(value));
    const code = (codes.find(([name]) => /otp|code/i.test(name)) ?? codes[0])?.[1] ?? null;
    const simple = `Template "${data.template_id}"${list.length ? `\n${list.map(([name, value]) => `${name}: ${value}`).join('\n')}` : ''}`;
    deliver({ app: 'sms', to, from: 'MSG91', ...write(templates, data.template_id, values, simple), code });
  }
  good(res, { message: requestId() });
}

/** "templates" are { template id: text } from the config file. */
export const msg91With = (templates) => (req, res, path, body, deliver) => {
  const { pathname, searchParams: query } = new URL(req.url, 'http://localhost');
  const key = req.headers.authkey || query.get('authkey');
  const call = `${req.method} ${pathname.slice(pathname.indexOf('/api/')).replace(/\/$/, '')}`;
  if (call === 'POST /api/v5/otp') return send(res, key, query, body, deliver, templates);
  if (call === 'GET /api/v5/otp/verify') return verify(res, key, query);
  if (call === 'GET /api/v5/otp/retry') return retry(req, res, key, query, deliver);
  if (call === 'POST /api/v5/flow') return flow(req, res, key, body, deliver, templates);
  return notYet(req, res, `MSG91 ${path}`);
};
export const msg91 = msg91With({});
