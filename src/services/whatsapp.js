// WhatsApp Cloud API: POST /{phone number id}/messages
import { randomBytes } from 'node:crypto';
import { fullNumber, notYet, remindCountryCode, reply } from './shared.js';

export function whatsapp(req, res, path, body, deliver) {
  if (!/^\/v[\d.]+\/\d+\/messages$/.test(path) || req.method !== 'POST') return notYet(req, res, `WhatsApp ${path}`);
  const fail = (code, message, details) => reply(res, 400, { error: { message: `(#${code}) ${message}`, type: 'OAuthException', code, error_data: { messaging_product: 'whatsapp', details }, fbtrace_id: randomBytes(8).toString('hex') } });
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return fail(100, 'Invalid parameter', 'The request is not valid JSON.');
  }
  const text = whatsappText(data);
  if (!text) return notYet(req, res, `WhatsApp message type "${data.type ?? 'text'}"`);
  const to = fullNumber(data.to, { plusOptional: true });
  if (!to) return fail(131009, 'Parameter value is not valid', `"${data.to}" is not a valid phone number.`);

  remindCountryCode(String(data.to), 'WhatsApp');
  // The code and the details: https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes
  // That page does not name the HTTP status, and says to look at the code instead. So it is 400 here, like the other errors.
  if (deliver.refuses?.({ app: 'whatsapp', to })) return fail(131056, '(Business Account, Consumer Account) pair rate limit hit', 'Too many messages sent from the sender phone number to the same recipient phone number in a short period of time.');
  deliver({ app: 'whatsapp', to, from: 'Your business', text });
  reply(res, 200, {
    messaging_product: 'whatsapp', contacts: [{ input: data.to, wa_id: to.slice(1) }],
    messages: [{ id: `wamid.${randomBytes(24).toString('base64url')}`, message_status: 'accepted' }],
  });
}

function whatsappText(data) {
  if (!data.type || data.type === 'text') return data.text?.body;
  if (data.type !== 'template') return null;
  const values = (data.template?.components ?? []).filter((part) => part.type === 'body').flatMap((part) => part.parameters ?? []).map((value) => value.text).filter(Boolean);
  // Login templates always use this sentence. Other templates show their name and values.
  if (values.length === 1 && /^\d{4,8}$/.test(values[0])) return `${values[0]} is your verification code.`;
  return `Template "${data.template?.name}"${values.length ? `: ${values.join(', ')}` : ''}`;
}
