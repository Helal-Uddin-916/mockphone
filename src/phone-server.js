// The virtual phone. It answers in the same shape as the real services and keeps the messages in memory.
import http from 'node:http';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const messages = [];
const screens = new Set();

/** Any 10 digits is a phone number, with or without +91. Returns null for anything else. */
export function tenDigits(value) {
  const digits = String(value ?? '').replace(/^whatsapp:/, '').replace(/[\s()+-]/g, '');
  const number = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^\d{10}$/.test(number) ? number : null;
}

function deliver(message) {
  const saved = { id: randomBytes(6).toString('hex'), time: Date.now(), ...message };
  messages.push(saved);
  if (messages.length > 200) messages.shift();
  for (const screen of screens) screen.write(`data: ${JSON.stringify({ add: saved })}\n\n`);
  console.log(`  MockPhone: ${message.app === 'sms' ? 'SMS' : 'WhatsApp'} to ${message.to}`);
}

const reply = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

function twilio(req, res, path, body) {
  const fail = (code, message) => reply(res, 400, { code, message, more_info: `https://www.twilio.com/docs/errors/${code}`, status: 400 });
  const account = path.match(/^\/2010-04-01\/Accounts\/([^/]+)\/Messages\.json$/)?.[1];
  if (!account || req.method !== 'POST') return notYet(req, res, `Twilio ${path}`);
  const form = new URLSearchParams(body);
  const [to, text] = [form.get('To'), form.get('Body')];
  const from = form.get('From') ?? form.get('MessagingServiceSid');
  if (!to) return fail(21604, "A 'To' phone number is required.");
  if (!from) return fail(21603, "A 'From' phone number is required.");
  if (!text) return fail(21602, 'Message body is required.');
  if (!tenDigits(to)) return fail(21211, `Invalid 'To' Phone Number: ${to}`);

  deliver({ app: to.startsWith('whatsapp:') ? 'whatsapp' : 'sms', to: tenDigits(to), from: from.replace('whatsapp:', ''), text });
  const sid = `SM${randomBytes(16).toString('hex')}`;
  const now = new Date().toUTCString().replace('GMT', '+0000');
  reply(res, 201, {
    account_sid: account, api_version: '2010-04-01', body: text, date_created: now, date_sent: null, date_updated: now,
    direction: 'outbound-api', error_code: null, error_message: null, from: form.get('From'),
    messaging_service_sid: form.get('MessagingServiceSid'), num_media: '0', num_segments: '1', price: null, price_unit: 'USD',
    sid, status: 'queued', subresource_uris: { media: `/2010-04-01/Accounts/${account}/Messages/${sid}/Media.json` }, to,
    uri: `/2010-04-01/Accounts/${account}/Messages/${sid}.json`,
  });
}

function whatsapp(req, res, path, body) {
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
  if (!tenDigits(data.to)) return fail(131009, 'Parameter value is not valid', `"${data.to}" is not a valid phone number.`);

  deliver({ app: 'whatsapp', to: tenDigits(data.to), from: 'Your business', text });
  reply(res, 200, {
    messaging_product: 'whatsapp', contacts: [{ input: data.to, wa_id: String(data.to).replace(/\D/g, '') }],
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

function notYet(req, res, what) {
  console.log(`  MockPhone does not copy this yet: ${req.method} ${what}`);
  reply(res, 501, { message: `MockPhone does not copy this yet: ${req.method} ${what}`, status: 501 });
}

const isLocal = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)(:\d+)?$/.test(host);
const page = '<!doctype html><html lang="en" data-mockphone="page"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MockPhone</title><body><script src="/mockphone.js"></script></body></html>';

async function handle(req, res) {
  if (!isLocal(req.headers.host)) return reply(res, 403, { message: 'MockPhone only works on this computer.' });
  const { pathname } = new URL(req.url, 'http://localhost');
  let body = '';
  for await (const chunk of req) body += chunk;

  const [, host, path] = pathname.match(/^\/service\/([^/]+)(\/.*)$/) ?? [];
  if (host === 'api.twilio.com') return twilio(req, res, path, body);
  if (host === 'graph.facebook.com') return whatsapp(req, res, path, body);

  // Only pages opened on this computer may read the messages.
  const origin = req.headers.origin;
  if (origin) {
    if (!isLocal(origin.replace(/^https?:\/\//, ''))) return reply(res, 403, { message: 'Not allowed.' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (pathname === '/mockphone.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(await readFile(new URL('./phone-screen.js', import.meta.url)));
  }
  if (pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ all: messages })}\n\n`);
    screens.add(res);
    return res.on('close', () => screens.delete(res));
  }
  if (pathname === '/clear' && req.method === 'POST') {
    messages.length = 0;
    for (const screen of screens) screen.write('data: {"all":[]}\n\n');
    return res.writeHead(204).end();
  }
  if (pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page);
  }
  reply(res, 404, { message: 'Not found' });
}

const inUse = (port) => new Promise((resolve) => {
  const socket = net.connect(port, 'localhost');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

/** Starts on the wanted port, or on the next free one. */
export async function startPhone(port) {
  const server = http.createServer((req, res) => handle(req, res).catch((error) => {
    console.error('  MockPhone error:', error.message);
    if (!res.headersSent) reply(res, 500, { message: error.message });
  }));
  for (let tries = 0; tries < 20; tries++, port++) {
    if (await inUse(port)) continue;
    const started = await new Promise((resolve, reject) => {
      server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(false) : reject(error)));
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (started) return port;
  }
  throw new Error('MockPhone could not find a free port.');
}
