// Small helpers that every copied service needs.
import { randomBytes } from 'node:crypto';

export const randomId = (prefix) => prefix + randomBytes(16).toString('hex');

export function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** Twilio sends every error in this shape. */
export const twilioError = (res, status, code, message) => reply(res, status, { code, message, more_info: `https://www.twilio.com/docs/errors/${code}`, status });

/**
 * Returns the full number, like +919876543210 or +15558675310. Returns null if it is not a phone number.
 * - Any 10 digits is an Indian number, with or without 91 in front.
 * - Other countries need the + and the country code, 8 to 15 digits in total. 15 is the limit of the
 *   international format: https://www.twilio.com/docs/glossary/what-e164
 * - plusOptional is for WhatsApp, which also sends full numbers without the +, like 15558675310.
 */
export function fullNumber(value, { plusOptional = false } = {}) {
  const text = String(value ?? '').replace(/^whatsapp:/, '').replace(/[\s()-]/g, '');
  const [, plus, digits] = text.match(/^(\+?)(\d+)$/) ?? [];
  if (!digits) return null;
  if (!plus && digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91')) return digits.length === 12 ? `+${digits}` : null;
  // No country code starts with 0.
  return (plus || plusOptional) && /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

/** A number without the country code works here, but it can fail later with the real service. So say it early. */
export function remindCountryCode(to, service = 'Twilio') {
  if (/^(whatsapp:)?\s*\+/.test(to)) return;
  const reason = service === 'WhatsApp'
    // https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers
    ? 'without the + the real WhatsApp can put your own country code in front, and the message goes to a wrong number'
    : 'the real Twilio needs the + and the country code';
  console.log(`  MockPhone: ${to} works here, but ${reason}. Use ${fullNumber(to, { plusOptional: true })}`);
}

export function notYet(req, res, what) {
  console.log(`  MockPhone does not copy this yet: ${req.method} ${what}`);
  reply(res, 501, { message: `MockPhone does not copy this yet: ${req.method} ${what}`, status: 501 });
}
