// OpenWA-OTP: a program that developers run themselves. It makes the OTP, sends it by WhatsApp and checks it.
// Its README does not describe every answer, so the rules below follow its code:
// https://github.com/UmangSattawan/OpenWA-OTP/blob/1e86b6e94bcb0a54bfc06c017af1869918f36def/src/index.js#L156
// https://github.com/UmangSattawan/OpenWA-OTP/blob/1e86b6e94bcb0a54bfc06c017af1869918f36def/src/otp.js
// Not copied: its limit of 40 sends and 60 checks in 15 minutes, and if your app name and API key exist.
import { randomBytes, randomInt } from 'node:crypto';
import { fullNumber, notYet, reply } from './shared.js';

const MAX_ATTEMPTS = 5;
const NORMAL = { otpLength: 6, otpTtlSeconds: 300, recipientCooldownSeconds: 60 };

const fail = (res, status, error, more) => reply(res, status, { ok: false, ...more, error });

/** Only the digits, and 10 digits get 91 in front. A number that is not in quotes is refused, like in the real one. */
function readPhone(value) {
  const digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
  return digits.length === 10 ? `91${digits}` : digits;
}

function readBody(req, body) {
  if (!/^application\/json/i.test(req.headers['content-type'] ?? '')) return {};
  try { return JSON.parse(body) ?? {}; } catch { return {}; }
}

/** "settings" have the same names as in OpenWA-OTP. */
export function openwaOtp(settings = {}) {
  const { otpLength, otpTtlSeconds, recipientCooldownSeconds } = { ...NORMAL, ...settings };
  const pending = new Map(); // API key + phone number -> { code, until, attempts }
  const cooldowns = new Map(); // phone number -> the time when the next OTP is allowed

  function send(res, key, app, body, deliver) {
    const phone = readPhone(body.phone);
    if (phone.length < 10 || phone.length > 15) return fail(res, 400, 'Provide a valid mobile number (e.g. 9876543210 or 919876543210).');
    const refused = deliver.refuses?.({ app: 'whatsapp', to: `+${phone}` });
    const retryAfter = refused ? recipientCooldownSeconds || NORMAL.recipientCooldownSeconds : Math.ceil(((cooldowns.get(phone) ?? 0) - Date.now()) / 1000);
    if (retryAfter > 0) {
      if (!refused) console.log(`  MockPhone: no new OTP for +${phone}, because OpenWA-OTP waits ${recipientCooldownSeconds} seconds. To change it, set recipientCooldownSeconds in your config file`);
      return reply(res, 429, { ok: false, error: `Please wait ${retryAfter}s before requesting another OTP for this number.`, retryAfter });
    }
    const to = fullNumber(`+${phone}`);
    if (!to) return fail(res, 400, 'This phone number is not registered on WhatsApp.');

    const code = String(randomInt(10 ** (otpLength - 1), 10 ** otpLength));
    pending.set(`${key} ${phone}`, { code, until: Date.now() + otpTtlSeconds * 1000, attempts: 0 });
    cooldowns.set(phone, Date.now() + recipientCooldownSeconds * 1000);
    // The real text is in your OpenWA-OTP dashboard, so the phone shows a simple one.
    deliver({ app: 'whatsapp', to, from: 'OpenWA-OTP', text: `Your one-time password (OTP) is: ${code}\n\nValid for ${Math.max(1, Math.round(otpTtlSeconds / 60))} minutes.`, code });
    reply(res, 200, { ok: true, app, message: `OTP sent to +${phone} on WhatsApp.`, expiresIn: otpTtlSeconds, messageId: `3EB0${randomBytes(9).toString('hex').toUpperCase()}` });
  }

  function verify(res, key, app, body) {
    const phone = readPhone(body.phone);
    const otp = String(body.otp ?? '').replace(/\s+/g, '');
    if (!phone || !otp) return fail(res, 400, 'Phone number and OTP are required.');
    const id = `${key} ${phone}`;
    const one = pending.get(id);
    const no = (status, error, more) => reply(res, status, { ok: false, verified: false, error, ...more });
    if (!one) return no(400, 'OTP not found or already used.');
    if (Date.now() > one.until || one.attempts >= MAX_ATTEMPTS) {
      pending.delete(id);
      return Date.now() > one.until ? no(400, 'OTP expired. Request a new one.') : no(429, 'Too many invalid attempts. Request a new OTP.');
    }
    one.attempts += 1;
    if (otp !== one.code) return no(400, 'Invalid OTP.', { attemptsLeft: MAX_ATTEMPTS - one.attempts });
    pending.delete(id); // a code works once
    reply(res, 200, { ok: true, app, verified: true, message: 'OTP verified successfully.' });
  }

  return (req, res, path, body, deliver) => {
    const [, slug, action] = path.match(/^\/api\/v1\/(?:apps\/([^/]+)\/)?(send|verify)-otp\/?$/i) ?? [];
    if (!action || req.method !== 'POST') return notYet(req, res, `OpenWA-OTP ${path}`);
    const key = (req.headers['x-api-key'] || req.headers.authorization?.match(/^bearer (.*)$/i)?.[1] || '').trim();
    if (!key) return fail(res, 401, slug ? 'Unauthorized: invalid or missing API key for this endpoint.' : 'Unauthorized: invalid or missing x-api-key.');
    const app = slug?.toLowerCase() ?? 'my-app'; // without a name in the address, only the real one knows it
    if (action.toLowerCase() === 'send') return send(res, key, app, readBody(req, body), deliver);
    return verify(res, key, app, readBody(req, body));
  };
}
