// Small helpers that every copied service needs.
import { randomBytes } from 'node:crypto';

export const randomId = (prefix) => prefix + randomBytes(16).toString('hex');

export function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** Twilio sends every error in this shape. */
export const twilioError = (res, status, code, message) => reply(res, status, { code, message, more_info: `https://www.twilio.com/docs/errors/${code}`, status });

/** Any 10 digits is a phone number, with or without +91. Returns null for anything else. */
export function tenDigits(value) {
  const digits = String(value ?? '').replace(/^whatsapp:/, '').replace(/[\s()+-]/g, '');
  const number = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^\d{10}$/.test(number) ? number : null;
}

/** A number without +91 works here, but it can fail later with the real service. So say it early. */
export function remindCountryCode(to) {
  if (!/^(whatsapp:)?\+/.test(to)) console.log(`  MockPhone: ${to} works here, but the real Twilio needs the country code. Use +91${tenDigits(to)}`);
}

export function notYet(req, res, what) {
  console.log(`  MockPhone does not copy this yet: ${req.method} ${what}`);
  reply(res, 501, { message: `MockPhone does not copy this yet: ${req.method} ${what}`, status: 501 });
}
