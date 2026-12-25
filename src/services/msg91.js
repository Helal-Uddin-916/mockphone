// MSG91: sends an OTP, checks it, sends it again, and sends a Flow SMS.
// The rules below follow the documentation: https://docs.msg91.com/otp and https://docs.msg91.com/sms
// Most errors have status 200, and only "type" says that something is wrong. That is how the real MSG91 does it.
import { randomBytes, randomInt } from 'node:crypto';
import { fullNumber, notYet, reply } from './shared.js';

const MINUTE = 60_000;
const MAX_RETRIES = 2;
const pending = new Map(); // auth key + phone number -> { code, until, retries, text }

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

const parse = (body) => {
  try { return JSON.parse(body || '{}') ?? {}; } catch { return {}; }
};

// https://docs.msg91.com/otp/sendotp
function send(res, key, query, body, deliver) {
  if (!key) return noKey(res);
  const mobile = query.get('mobile');
  const to = read(mobile);
  if (!to) return bad(res, NO_NUMBER);
  if (!query.get('template_id')) return bad(res, BAD_TEMPLATE);

  const length = setting(query, 'otp_length', 4, 4, 9);
  const minutes = setting(query, 'otp_expiry', 15, 1, 10_080);
  const code = query.get('otp') || String(randomInt(10 ** length)).padStart(length, '0');
  // The real text is in your MSG91 account, so the phone shows a simple one with your values.
  const values = Object.entries(parse(body)).map(([name, value]) => `${name}: ${value}`);
  const text = `Your OTP is ${code}.${values.length ? ` (${values.join(', ')})` : ''}`;
  // Not documented: what happens to an older code. Here the newest code counts.
  pending.set(`${key} ${to}`, { code, until: Date.now() + minutes * MINUTE, retries: 0, text });
  remind(mobile, to);
  deliver({ app: 'sms', to, from: 'MSG91', text, code });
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
  if (one.retries >= MAX_RETRIES) return bad(res, 'OTP retry count maxed out');
  one.retries += 1;
  deliver({ app: 'sms', to, from: 'MSG91', text: one.text, code: one.code });
  good(res, { message: 'retry send successfully' });
}

// https://docs.msg91.com/sms/send-sms
function flow(req, res, key, body, deliver) {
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
    const text = `Template "${data.template_id}"${list.length ? `\n${list.map(([name, value]) => `${name}: ${value}`).join('\n')}` : ''}`;
    deliver({ app: 'sms', to, from: 'MSG91', text, code });
  }
  good(res, { message: requestId() });
}

export function msg91(req, res, path, body, deliver) {
  const { pathname, searchParams: query } = new URL(req.url, 'http://localhost');
  const key = req.headers.authkey || query.get('authkey');
  const call = `${req.method} ${pathname.slice(pathname.indexOf('/api/')).replace(/\/$/, '')}`;
  if (call === 'POST /api/v5/otp') return send(res, key, query, body, deliver);
  if (call === 'GET /api/v5/otp/verify') return verify(res, key, query);
  if (call === 'GET /api/v5/otp/retry') return retry(req, res, key, query, deliver);
  if (call === 'POST /api/v5/flow') return flow(req, res, key, body, deliver);
  return notYet(req, res, `MSG91 ${path}`);
}
