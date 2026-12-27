// The virtual phone. It answers in the same shape as the real services and keeps the messages in memory.
import http from 'node:http';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isLocal } from './pages.js';
import { custom } from './services/custom.js';
import { msg91 } from './services/msg91.js';
import { fullNumber, reply } from './services/shared.js';
import { twilioMessages } from './services/twilio-messages.js';
import { twilioVerify } from './services/twilio-verify.js';
import { whatsapp } from './services/whatsapp.js';
import { autofillLine, findCode, smsParts } from './text.js';

const services = new Map([['api.twilio.com', twilioMessages], ['verify.twilio.com', twilioVerify], ['graph.facebook.com', whatsapp], ['control.msg91.com', msg91], ['api.msg91.com', msg91]]);

const messages = [];
const screens = new Set();

// Problems that the developer turned on, for each phone number. "stopped" and "coming" count its messages.
export const PROBLEMS = ['late', 'lost', 'off', 'swapped', 'refused'];
const LATE = 10_000;
const SWAPPED = 3000; // the old message comes this long after the new one
const held = new Map(); // full number -> how to let its waiting message go, for "swapped"
const numbers = new Map(); // full number -> { problem, stopped, coming }
const stateOf = (to) => numbers.get(to) ?? numbers.set(to, { problem: null, stopped: 0, coming: 0 }).get(to);
const tell = (update) => { for (const screen of screens) screen.write(`data: ${JSON.stringify(update)}\n\n`); };
const tellNumbers = (about) => tell({ numbers: Object.fromEntries(numbers), about });

/** Every service calls this. Returns what happens to the message: { problem, wait, arrived }. wait is in milliseconds, and arrived is a promise. */
function deliver(message) {
  const state = stateOf(message.to);
  const { problem } = state;
  const about = { to: message.to, app: message.app };
  if (problem === 'refused') console.log(`  MockPhone: "Too many requests" does nothing here, because ${message.from} has no documented answer for it`);
  if (!problem || problem === 'refused') {
    arrive(message);
    return { problem, wait: 0 };
  }
  const name = `${message.app === 'sms' ? 'SMS' : 'WhatsApp'} to ${message.to}`;
  if (problem === 'swapped') {
    const release = held.get(message.to);
    if (release) {
      arrive(message);
      release(SWAPPED);
      return { problem, wait: 0 };
    }
    console.log(`  MockPhone: ${name} waits until you send again, because you test a problem`);
    state.coming += 1;
    const arrived = new Promise((resolve) => {
      held.set(message.to, (time) => {
        held.delete(message.to);
        setTimeout(() => {
          state.coming -= 1;
          arrive(message);
          tellNumbers();
          resolve();
        }, time);
      });
    });
    tellNumbers(about);
    return { problem, wait: 0, arrived };
  }
  if (problem === 'late') {
    console.log(`  MockPhone: ${name} comes in ${LATE / 1000} seconds, because you test a problem`);
    state.coming += 1;
    setTimeout(() => {
      state.coming -= 1;
      arrive(message);
      tellNumbers();
    }, LATE);
  } else {
    console.log(`  MockPhone: ${name} does not arrive, because you test a problem`);
    state.stopped += 1;
  }
  tellNumbers(about);
  return { problem, wait: problem === 'late' ? LATE : 0 };
}

/** A service that knows how the real one refuses "too many requests" asks this first. If true, it answers with that error. */
deliver.refuses = ({ to, app }) => {
  const state = stateOf(to);
  if (state.problem !== 'refused') return false;
  console.log(`  MockPhone: ${app === 'sms' ? 'SMS' : 'WhatsApp'} to ${to} is refused, because you test a problem`);
  state.stopped += 1;
  tellNumbers({ to, app });
  return true;
};

function setProblem(res, body) {
  let wanted = {};
  try { wanted = JSON.parse(body) ?? {}; } catch { /* the answer below explains it */ }
  const to = fullNumber(wanted.to);
  const problem = wanted.problem ?? null;
  if (!to || (problem && !PROBLEMS.includes(problem))) return reply(res, 400, { message: `Send a phone number and a problem: null, ${PROBLEMS.join(', ')}.` });
  Object.assign(stateOf(to), { problem, stopped: 0 });
  if (problem !== 'swapped') held.get(to)?.(0); // a waiting message is not lost
  tellNumbers();
  res.writeHead(204).end();
}

/** "realText" says that the phone company gets exactly this text. Then its length can be checked. */
function arrive({ realText, ...message }) {
  const autofill = message.app === 'sms' ? autofillLine(message.text) : null;
  // "code" is the OTP. A service that knows it passes it. Otherwise it is in the autofill line or somewhere in the text.
  const code = autofill?.code ?? findCode(message.text);
  const saved = { id: randomBytes(6).toString('hex'), time: Date.now(), code, ...(realText && message.app === 'sms' && smsParts(message.text)), ...(autofill && { autofill }), ...message };
  messages.push(saved);
  if (messages.length > 200) messages.shift();
  tell({ add: saved });
  console.log(`  MockPhone: ${message.app === 'sms' ? 'SMS' : 'WhatsApp'} to ${message.to}`);
}

const page = '<!doctype html><html lang="en" data-mockphone="page"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MockPhone</title><body><script src="/mockphone.js"></script></body></html>';

/** For automatic tests: the messages as JSON, newest first. Example: /messages?to=+919876543210&app=sms */
function list(req, res, search) {
  // A + in an address means a space, so "to=+91..." arrives here as " 91...".
  const typed = search.get('to')?.replace(/^ /, '+');
  const to = typed && fullNumber(typed, { plusOptional: true });
  const app = search.get('app');
  if (typed !== undefined && !to) return reply(res, 400, { message: `"${typed}" is not a phone number. Write it like +919876543210.` });
  if (app && !['sms', 'whatsapp'].includes(app)) return reply(res, 400, { message: `"${app}" is not an app of this phone. Use sms or whatsapp.` });
  res.setHeader('Cache-Control', 'no-store');
  if (numbers.get(to)?.problem) res.setHeader('X-MockPhone-Problem', numbers.get(to).problem);
  reply(res, 200, messages.filter((message) => (!to || message.to === to) && (!app || message.app === app)).reverse());
}

async function handle(req, res) {
  if (!isLocal(req.headers.host)) return reply(res, 403, { message: 'MockPhone only works on this computer.' });
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  let body = '';
  for await (const chunk of req) body += chunk;

  const [, host, path] = pathname.match(/^\/service\/([^/]+)(\/.*)$/) ?? [];
  const answer = services.get(host);
  if (answer) return answer(req, res, path, body, deliver);

  // Only pages opened on this computer may read the messages.
  const origin = req.headers.origin;
  if (req.headers['sec-fetch-site'] === 'cross-site' && pathname !== '/') return reply(res, 403, { message: 'Not allowed.' });
  if (origin) {
    if (!isLocal(origin.replace(/^https?:\/\//, ''))) return reply(res, 403, { message: 'Not allowed.' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (pathname === '/mockphone.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(await readFile(new URL('./phone-screen.js', import.meta.url)));
  }
  if (pathname === '/messages' && req.method === 'GET') return list(req, res, searchParams);
  if (pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ all: messages, numbers: Object.fromEntries(numbers) })}\n\n`);
    screens.add(res);
    return res.on('close', () => screens.delete(res));
  }
  if (pathname === '/clear' && req.method === 'POST') {
    messages.length = 0;
    tell({ all: [], numbers: Object.fromEntries(numbers) });
    return res.writeHead(204).end();
  }
  if (pathname === '/problem' && req.method === 'POST') return setProblem(res, body);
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

/** Starts on the wanted port, or on the next free one. "own" are the services from the config file. */
export async function startPhone(port, own = []) {
  for (const service of own) services.set(service.host, service.answer ?? custom(service));
  const server = http.createServer((req, res) => handle(req, res).catch((error) => {
    console.error('  MockPhone error:', error.message);
    if (!res.headersSent) reply(res, 500, { message: error.message });
  }));
  for (let tries = 0; tries < 20; tries++, port++) {
    if (services.has(`localhost:${port}`) || await inUse(port)) continue;
    const started = await new Promise((resolve, reject) => {
      server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(false) : reject(error)));
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (started) return port;
  }
  throw new Error('MockPhone could not find a free port.');
}
