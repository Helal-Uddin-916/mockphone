// Twilio Verify: Twilio makes the OTP, sends it and checks it. Your code never sees the OTP.
// The rules below follow Twilio's documentation: https://www.twilio.com/docs/verify/api
import { randomInt } from 'node:crypto';
import { fullNumber, notYet, randomId, remindCountryCode, reply, twilioError } from './shared.js';

const LIFETIME = 10 * 60_000; // a code works for 10 minutes
const MAX_SENDS = 5;
const MAX_CHECKS = 5;

const all = new Map(); // verification SID -> verification
const pending = new Map(); // Verify service + phone number -> the verification that is waiting for its code

const day = (time) => new Date(time).toISOString().replace(/\.\d+Z$/, 'Z');
const keyOf = (service, to) => `${service} ${fullNumber(to)}`;

function forgetOld() {
  for (const [sid, one] of all) {
    if (Date.now() - one.created < LIFETIME) continue;
    all.delete(sid);
    if (pending.get(one.key) === one) pending.delete(one.key);
  }
}

function finish(one, status) {
  one.status = status;
  one.updated = Date.now();
  pending.delete(one.key);
  if (status === 'approved') all.delete(one.sid); // Twilio also forgets it once the right code was used
}

const describe = (one) => ({
  sid: one.sid, service_sid: one.service, account_sid: one.account, to: one.to, channel: one.channel, status: one.status,
  valid: one.status === 'approved', date_created: day(one.created), date_updated: day(one.updated), lookup: {}, amount: null, payee: null,
  send_code_attempts: one.attempts, sna: null, url: `https://verify.twilio.com/v2/Services/${one.service}/Verifications/${one.sid}`,
});

function send(req, res, service, form, deliver) {
  const [to, channel, customCode] = [form.get('To'), form.get('Channel'), form.get('CustomCode')];
  if (!fullNumber(to)) return twilioError(res, 400, 60200, `Invalid parameter \`To\`: ${to}`);
  if (['call', 'email', 'sna', 'auto'].includes(channel)) return notYet(req, res, `Twilio Verify channel "${channel}"`);
  if (!['sms', 'whatsapp'].includes(channel)) return twilioError(res, 400, 60200, `Invalid parameter \`Channel\`: ${channel}`);
  if (customCode !== null && !/^.{4,10}$/.test(customCode)) return twilioError(res, 400, 60200, 'Invalid parameter `CustomCode`');

  const key = keyOf(service, to);
  let one = pending.get(key);
  // https://www.twilio.com/docs/api/errors/60203
  if (one?.attempts.length >= MAX_SENDS || deliver.refuses?.({ app: channel, to: fullNumber(to) })) return twilioError(res, 429, 60203, 'Max send attempts reached');
  if (!one) {
    const user = Buffer.from((req.headers.authorization ?? '').replace(/^Basic /, ''), 'base64').toString().split(':')[0];
    one = {
      key, service, to, sid: randomId('VE'), account: user.startsWith('AC') ? user : `AC${'0'.repeat(32)}`, status: 'pending',
      code: customCode ?? String(randomInt(1_000_000)).padStart(6, '0'), checks: 0, attempts: [], created: Date.now(),
    };
    all.set(one.sid, one);
    pending.set(key, one);
  }
  // Sending again keeps the same code, like the real service.
  one.channel = channel;
  one.updated = Date.now();
  one.attempts.push({ time: day(one.updated), channel: channel === 'sms' ? 'SMS' : channel, attempt_sid: randomId('VL') });

  remindCountryCode(to);
  const name = form.get('CustomFriendlyName');
  const text = channel === 'sms' ? `Your ${name ? `${name} ` : ''}verification code is: ${one.code}` : `${one.code} is your verification code.`;
  deliver({ app: channel, to: fullNumber(to), from: 'Twilio Verify', text, code: one.code });
  reply(res, 201, describe(one));
}

function check(res, service, form) {
  const [to, sid] = [form.get('To'), form.get('VerificationSid')];
  if (!to && !sid) return twilioError(res, 400, 60200, 'Invalid parameter: send either `To` or `VerificationSid`');
  const one = sid ? all.get(sid) : pending.get(keyOf(service, to));
  // The code was already used, is older than 10 minutes, or was never sent.
  if (one?.status !== 'pending' || one.service !== service) return twilioError(res, 404, 20404, `The requested resource /Services/${service}/VerificationCheck was not found`);
  if (one.checks >= MAX_CHECKS) return twilioError(res, 429, 60202, 'Max check attempts reached');

  one.checks += 1;
  one.updated = Date.now();
  // A wrong code is not an error in Twilio. The status just stays "pending".
  if (form.get('Code') === one.code) finish(one, 'approved');
  const { sid: id, service_sid, account_sid, to: number, channel, status, valid, amount, payee, date_created, date_updated } = describe(one);
  reply(res, 201, { sid: id, service_sid, account_sid, to: number, channel, status, valid, amount, payee, sna_attempts_error_codes: [], date_created, date_updated });
}

function open(req, res, service, name, form) {
  const one = all.get(name) ?? pending.get(keyOf(service, name));
  if (one?.service !== service) return twilioError(res, 404, 20404, `The requested resource /Services/${service}/Verifications/${name} was not found`);
  if (req.method === 'POST') {
    const status = form.get('Status');
    if (!['canceled', 'approved'].includes(status)) return twilioError(res, 400, 60200, `Invalid parameter \`Status\`: ${status}`);
    finish(one, status);
  }
  reply(res, 200, describe(one));
}

export function twilioVerify(req, res, path, body, deliver) {
  const [, service, kind, name] = path.match(/^\/v2\/Services\/([^/]+)\/(Verifications|VerificationCheck)(?:\/([^/]+))?$/) ?? [];
  const form = new URLSearchParams(body);
  forgetOld();
  if (kind === 'Verifications' && !name && req.method === 'POST') return send(req, res, service, form, deliver);
  if (kind === 'VerificationCheck' && !name && req.method === 'POST') return check(res, service, form);
  if (kind === 'Verifications' && name && ['GET', 'POST'].includes(req.method)) return open(req, res, service, decodeURIComponent(name), form);
  return notYet(req, res, `Twilio Verify ${path}`);
}
