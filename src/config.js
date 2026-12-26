// Reads mockphone.config.mjs from your project. There you can describe SMS companies that MockPhone does not know.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOSTS, serviceName } from './services/hosts.js';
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

/** Returns a list of { host, handle } for your own companies and { host, answer } for OpenWA-OTP. It is empty if there is no file. */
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
  const { services = config?.openwaOtp ? [] : undefined, openwaOtp: openwa } = config ?? {};
  if (!Array.isArray(services)) throw wrong('it needs "export default { services: [ ... ] }" or "export default { openwaOtp: { url: ... } }".');
  const seen = new Set();
  for (const { host, handle } of services.map((one) => one ?? {})) {
    if (typeof host !== 'string' || !/^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host)) throw wrong(`"${host}" is not a host. Write only the name in small letters, like 'api.example.com', without https:// and without a path.`);
    if (/^127\.|^0\.0\.0\.0$|\.localhost$/.test(host)) throw wrong(`"${host}" is this computer. MockPhone catches only calls to other computers.`);
    if (HOSTS.includes(host)) throw wrong(`MockPhone already copies ${host}.`);
    if (seen.has(host)) throw wrong(`${host} is there twice.`);
    if (typeof handle !== 'function') throw wrong(`${host} needs a function "handle".`);
    seen.add(host);
  }
  if (!openwa) return services;
  const own = readOpenwa(openwa, wrong);
  if (HOSTS.includes(own.host) || seen.has(own.host)) throw wrong(`${own.host} is already used for another service.`);
  return [...services, own];
}
