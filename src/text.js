// Reads an SMS like a phone company and a phone do: how many parts it has, and if the OTP can fill itself in.

// The letters of a normal SMS (GSM-7): https://www.twilio.com/docs/glossary/what-is-gsm-7-character-encoding
const ONE = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà');
const TWO = new Set('\f^{}\\[~]|€'); // these count as two characters

/**
 * An SMS has 160 characters. With one other character, like ₹ or an emoji, it has only 70. A longer text is sent
 * in parts of 153 or 67, and every part is paid: https://www.twilio.com/docs/glossary/what-sms-character-limit
 * Returns the number of parts, and the first character that makes the SMS shorter, or null.
 */
export function smsParts(text) {
  const characters = [...text];
  const because = characters.find((one) => !ONE.has(one) && !TWO.has(one)) ?? null;
  const size = (one) => (because ? one.length : TWO.has(one) ? 2 : 1);
  const [single, each] = because ? [70, 67] : [160, 153];
  if (characters.reduce((sum, one) => sum + size(one), 0) <= single) return { parts: 1, because };
  let parts = 1;
  let used = 0;
  for (const one of characters) {
    if (used + size(one) > each) { // a character is never cut in two
      parts += 1;
      used = 0;
    }
    used += size(one);
  }
  return { parts, because };
}

/**
 * Phones can fill in an OTP safely if the last line of the SMS is like "@example.com #123456".
 * The rules: https://wicg.github.io/sms-one-time-codes/#parsing
 * Returns { host, code }, or { wrong: true } if there is such a line but a phone cannot read it, or null.
 */
export function autofillLine(text) {
  const last = text.replace(/\r\n?/g, '\n').split('\n').at(-1);
  const [, host, code] = last.match(/^@(\S+) #(\S+)/) ?? [];
  if (host) return { host, code };
  return /@[\w-]+(\.[\w-]+)+\s+(\S+\s+)?#\w|#\w+\s+@[\w-]+\.\w/.test(text) ? { wrong: true } : null;
}

// Prices, like "Rs 2500", "₹2,500.00" or "2500 INR". In "482913 Rs 2500" the price is only the second number.
const PRICE = /(?:\b(?:rs|inr|usd|eur|gbp|aed)\b\.?|[₹$€£])\s*\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s*(?:rs|inr|rupees|usd|eur|gbp|aed)\b(?!\.?\s*\d)/gi;
const WORD = String.raw`\b(?:otp|code|pin|password|passcode)\b`;
const NUMBER = String.raw`(\b\d{4,8}\b|(?<![\w-]|\d )\d{3}[- ]\d{3}(?![\w-]| \d))`; // also 507-240 and 507 240
const PLACES = [
  `${NUMBER} is (?:your|the)\\b[^.!?\\n]*?${WORD}`, // 482913 is your OTP
  `${WORD}\\W{0,4}${NUMBER}`, // OTP: 482913
  `${WORD}[^.!?\\n]*?(?:\\bis\\b|[:=])\\s*${NUMBER}`, // Your OTP for the card ending 4321 is 482913
  `\\b(?:use|enter)\\s+${NUMBER}`, // Use 482913 to log in
].map((place) => new RegExp(place, 'i'));

/** Finds the OTP in a text: the number next to a word like "OTP", or else the longest number. Prices are skipped. */
export function findCode(text) {
  const rest = text.replace(PRICE, (price) => ' '.repeat(price.length));
  for (const place of PLACES) {
    const found = rest.match(place)?.[1];
    if (found) return found.replace(/\D/g, '');
  }
  const numbers = rest.match(/\b\d{4,8}\b/g) ?? [];
  return numbers.reduce((best, one) => (one.length > best.length ? one : best), '') || null;
}
