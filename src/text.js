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
