// Reads mockphone.config.mjs from your project. There you can describe SMS companies that MockPhone does not know.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOSTS } from './services/hosts.js';

const NAMES = ['mockphone.config.mjs', 'mockphone.config.js'];

/** Returns [{ host, handle }], or an empty list if there is no file. */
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
  const services = config?.services;
  if (!Array.isArray(services)) throw wrong('it needs "export default { services: [ ... ] }".');
  const seen = new Set();
  for (const { host, handle } of services.map((one) => one ?? {})) {
    if (typeof host !== 'string' || !/^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host)) throw wrong(`"${host}" is not a host. Write only the name in small letters, like 'api.example.com', without https:// and without a path.`);
    if (/^127\.|^0\.0\.0\.0$|\.localhost$/.test(host)) throw wrong(`"${host}" is this computer. MockPhone catches only calls to other computers.`);
    if (HOSTS.includes(host)) throw wrong(`MockPhone already copies ${host}.`);
    if (seen.has(host)) throw wrong(`${host} is there twice.`);
    if (typeof handle !== 'function') throw wrong(`${host} needs a function "handle".`);
    seen.add(host);
  }
  return services;
}
