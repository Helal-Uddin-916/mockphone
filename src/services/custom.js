// An SMS company that the developer described in mockphone.config.mjs.
import { fullNumber, notYet, reply } from './shared.js';

function readBody(type = '', body) {
  if (/json/i.test(type)) {
    try { return JSON.parse(body); } catch { return body; }
  }
  if (/x-www-form-urlencoded/i.test(type)) return Object.fromEntries(new URLSearchParams(body));
  // Some programs send JSON without saying it.
  try { return JSON.parse(body); } catch { return body; }
}

export const custom = ({ host, handle }) => async (req, res, path, body, deliver) => {
  const query = Object.fromEntries(new URL(req.url, 'http://localhost').searchParams);
  const send = ({ to, text, from = host, app = 'sms', code } = {}) => {
    const number = fullNumber(to, { plusOptional: true });
    if (!number) throw new Error(`"${to}" is not a phone number. Pass it to deliver like { to: '+919876543210', text: '...' }.`);
    if (typeof text !== 'string' || !text) throw new Error("The message has no text. Pass it to deliver like { to: '+919876543210', text: '...' }.");
    if (!['sms', 'whatsapp'].includes(app)) throw new Error(`"${app}" is not an app of this phone. Use sms or whatsapp.`);
    deliver({ app, to: number, from: String(from), text, realText: true, ...(code && { code: String(code) }) });
  };
  let answer;
  try {
    answer = await handle({ method: req.method, path, query, headers: req.headers, body: readBody(req.headers['content-type'], body) }, send);
  } catch (error) {
    console.error(`  MockPhone: "handle" for ${host} in your config file has an error: ${error.message}`);
    return reply(res, 500, { message: `MockPhone config for ${host}: ${error.message}` });
  }
  if (!answer) return notYet(req, res, `${host}${path}`);
  const { status = 200, body: content = '', headers = {} } = answer;
  const isText = typeof content === 'string';
  res.writeHead(status, { 'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json', ...headers });
  res.end(isText ? content : JSON.stringify(content));
};
