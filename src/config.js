// Reads mockphone.config.mjs from your project. There you can describe SMS companies that MockPhone does not know.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOSTS, serviceName } from './services/hosts.js';
import { msg91With } from './services/msg91.js';
import { openwaOtp } from './services/openwa-otp.js';

const NAMES = ['mockphone.config.mjs', 'mockphone.config.js'];

/** Reads { url, ...settings } of OpenWA-OTP. It may be on this computer, because it is a program that you run yourself. */
function readOpenwa({ url, ...settings }, wrong) {
  let address;
  try { address = new URL(url); } catch { /* the message below explains it */ }
  if (!/^https?:$/.test(address?.protocol) || address.pathname !== '/' || address.search) throw wrong(`openwaOtp needs a "url" like 'http://localhost:3001' or 'https://otp.example.com', without a path.`);
  const limits = { otpLength: [4, 6], otpTtlSeconds: [60, 1800], recipientCooldownSeconds: [0, 600] };
  for (const [name, value] of Object.entries(settings)) {
    if (!limits[name]) throw wrong(`openwaOtp does not know "${name}". It knows url, ${Object.keys(limits).join(', ')}.`);
    const [min, max] = limits[name];
    if (!Number.isInteger(value) || value < min || value > max || (name === 'otpLength' && value === 5)) throw wrong(`${name} must be ${name === 'otpLength' ? '4 or 6' : `a number from ${min} to ${max}`}.`);
  }
  return { host: serviceName(address.hostname, address.port || (address.protocol === 'https:' ? 443 : 80)), answer: openwaOtp(settings) };
}

/** Reads { templates: { id: text } } of MSG91, so that the phone can show the real text and check the values. */
function readMsg91({ templates }, wrong) {
  if (!templates || typeof templates !== 'object') throw wrong(`msg91 needs "templates", like { templates: { 'your template id': 'Your OTP is ##OTP##' } }.`);
  for (const [id, text] of Object.entries(templates)) {
    if (typeof text !== 'string' || !text) throw wrong(`the MSG91 template "${id}" needs a text.`);
    if (text.includes('{#')) throw wrong(`the MSG91 template "${id}" has values like {#var#}. Copy the text from MSG91, where they have names, like ##OTP##.`);
  }
  return ['control.msg91.com', 'api.msg91.com'].map((host) => ({ host, name: 'MSG91 templates', answer: msg91With(templates) }));
}

/** Returns a list of { host, handle } for your own companies and { host, answer } for the others. It is empty if there is no file. */
export async function readConfig(folder) {
  const name = NAMES.find((one) => existsSync(path.join(folder, one)));
  if (!name) return [];
  const wrong = (why) => new Error(`${name}: ${why}`);
  let config;
  try {
    config = (await import(pathToFileURL(path.join(folder, name)).href)).default;
  } catch (error) {
    throw wrong(error.message);
  }
  const { services = config?.openwaOtp || config?.msg91 ? [] : undefined, openwaOtp: openwa, msg91 } = config ?? {};
  if (!Array.isArray(services)) throw wrong('it needs "export default { ... }" with services, msg91 or openwaOtp.');
  const seen = new Set();
  for (const { host, handle } of services.map((one) => one ?? {})) {
    if (typeof host !== 'string' || !/^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host)) throw wrong(`"${host}" is not a host. Write only the name in small letters, like 'api.example.com', without https:// and without a path.`);
    if (/^127\.|^0\.0\.0\.0$|\.localhost$/.test(host)) throw wrong(`"${host}" is this computer. MockPhone catches only calls to other computers.`);
    if (HOSTS.includes(host)) throw wrong(`MockPhone already copies ${host}.`);
    if (seen.has(host)) throw wrong(`${host} is there twice.`);
    if (typeof handle !== 'function') throw wrong(`${host} needs a function "handle".`);
    seen.add(host);
  }
  const more = msg91 ? readMsg91(msg91, wrong) : [];
  if (!openwa) return [...services, ...more];
  const own = readOpenwa(openwa, wrong);
  if (HOSTS.includes(own.host) || seen.has(own.host)) throw wrong(`${own.host} is already used for another service.`);
  return [...services, ...more, own];
}
