// Runs inside your project before your own code. It does three things while you build:
// 1. Calls to the SMS and WhatsApp services go to the virtual phone. Every other call is untouched.
// 2. A call to these services that it could not catch is stopped, so nothing real is sent.
// 3. Your pages get the phone in the corner, but only when they are opened on this computer.
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import tls from 'node:tls';
import { isFromThisComputer, isLocal, rulesAllowPhone } from './pages.js';
import { HOSTS, sendsMessages, serviceName } from './services/hosts.js';

const port = Number(process.env.MOCKPHONE_PORT);
const own = (process.env.MOCKPHONE_HOSTS ?? '').split(',').filter(Boolean); // from mockphone.config.mjs
const SERVICES = new Set([...HOSTS, ...own]);
const PHONE_PATH = '/__mockphone/';

if (port && process.env.NODE_ENV !== 'production') {
  catchMessages();
  stopMissedCalls();
  showPhoneOnPages();
  bringPhoneToWebsite();
  syncBuiltinESMExports();
}

function catchMessages() {
  const phonePath = (host, path) => `/service/${host}${path}`;

  const toPhone = http.request;
  for (const module of [http, https]) {
    const realRequest = module.request;
    module.request = function request(...args) {
      const [first, second] = args;
      const url = typeof first === 'string' ? new URL(first) : first instanceof URL ? first : null;
      const options = url ? (typeof second === 'object' ? second : {}) : first;
      const host = serviceName(url?.hostname ?? options?.hostname ?? options?.host ?? 'localhost', (url ? url.port : options?.port) || (url?.protocol === 'https:' || module === https ? 443 : 80));
      if (!SERVICES.has(host)) return realRequest.apply(this, args);
      const path = url ? url.pathname + url.search : (options.path ?? '/');
      const onResponse = args.find((arg) => typeof arg === 'function');
      return toPhone({ method: options.method, headers: { ...options.headers, host: `127.0.0.1:${port}` }, hostname: '127.0.0.1', port, path: phonePath(host, path) }, onResponse);
    };
    module.get = (...args) => {
      const request = module.request(...args);
      request.end();
      return request;
    };
  }

  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
    const host = serviceName(url.hostname, url.port || (url.protocol === 'https:' ? 443 : 80));
    if (!SERVICES.has(host)) return realFetch(input, init);
    const target = `http://127.0.0.1:${port}${phonePath(host, url.pathname + url.search)}`;
    return realFetch(input instanceof Request ? new Request(target, input) : target, init);
  };
}

// Some libraries do not use fetch or node:https, like undici, or HTTP/2. Every one of them opens its connection here.
function stopMissedCalls() {
  const isService = (host) => sendsMessages(host, own);
  for (const [module, name] of [[tls, 'connect'], [net, 'connect'], [net, 'createConnection']]) {
    const realConnect = module[name];
    module[name] = function connect(...args) {
      const options = args.find((arg) => arg && typeof arg === 'object');
      const text = args.find((arg) => typeof arg === 'string');
      const to = options?.port ?? args[0];
      const host = [options?.servername, options?.host, text, !options?.host && !text && 'localhost'].map((one) => one && serviceName(one, to)).find(isService);
      if (!host) return realConnect.apply(this, args);
      const why = `MockPhone stopped a call to ${host}, so no real message is sent. It cannot show this message, because the call was not made with fetch, node:http or node:https${SERVICES.has(host) ? '' : ', or it goes to another region'}.`;
      console.error(`  ${why}`);
      const socket = new net.Socket();
      process.nextTick(() => socket.destroy(Object.assign(new Error(why), { code: 'MOCKPHONE_STOPPED' })));
      return socket;
    };
  }
}

/** Reads and changes headers in all three forms that writeHead takes: an object, [name, value, ...] or [[name, value], ...]. */
function headerList(passed) {
  const same = (key, name) => String(key).toLowerCase() === name;
  if (!Array.isArray(passed)) {
    const key = (name) => Object.keys(passed ?? {}).find((k) => same(k, name));
    return { get: (name) => passed?.[key(name)], set: (name, value) => { passed[key(name)] = value; } };
  }
  if (Array.isArray(passed[0])) {
    const pair = (name) => passed.find(([k]) => same(k, name));
    return { get: (name) => pair(name)?.[1], set: (name, value) => { pair(name)[1] = value; } };
  }
  const place = (name) => passed.findIndex((k, i) => i % 2 === 0 && same(k, name));
  return { get: (name) => (place(name) < 0 ? undefined : passed[place(name) + 1]), set: (name, value) => { passed[place(name) + 1] = value; } };
}

function showPhoneOnPages() {
  const tag = Buffer.from(`\n<script src="${PHONE_PATH}mockphone.js" defer></script>\n`);
  const { write, end, writeHead } = http.ServerResponse.prototype;
  const wanted = Symbol('mockphone');
  let told = false;

  const isPage = (type, encoding) => /^text\/html/i.test(String(type ?? '')) && !encoding;
  // Decides once per page, just before its headers leave, because the page becomes a little longer.
  const prepare = (res, passed) => {
    if (res[wanted] !== undefined || res.headersSent) return;
    const list = headerList(passed);
    const find = (name) => list.get(name) ?? res.getHeader(name);
    const { method, headers } = res.req ?? {};
    res[wanted] = method === 'GET' && ['document', undefined].includes(headers?.['sec-fetch-dest']) && isLocal(headers?.host) && isPage(find('content-type'), find('content-encoding'));
    if (res[wanted] && !rulesAllowPhone(find('content-security-policy'), headers.host)) {
      res[wanted] = false;
      if (!told) console.log(`  MockPhone: the security rules of ${res.req.url} do not allow the phone on the page. See your messages here: http://localhost:${port}`);
      told = true;
    }
    if (!res[wanted]) return;
    // Hono does not send the length as a header, but gives it to Node in this field.
    if (typeof res._contentLength === 'number') res._contentLength += tag.length;
    const length = Number(find('content-length'));
    if (!length) return;
    if (list.get('content-length') !== undefined) list.set('content-length', String(length + tag.length));
    else res.setHeader('Content-Length', length + tag.length);
  };

  http.ServerResponse.prototype.writeHead = function (status, ...rest) {
    const place = rest.findIndex((value) => value && typeof value === 'object');
    if (status === 200) {
      // A copy, because your code may use the same headers again for the next page.
      const passed = rest[place];
      if (Array.isArray(passed)) rest[place] = passed.map((item) => (Array.isArray(item) ? [...item] : item));
      else if (passed) rest[place] = { ...passed };
      prepare(this, rest[place]);
    }
    else this[wanted] ??= false;
    return writeHead.call(this, status, ...rest);
  };
  http.ServerResponse.prototype.write = function (...args) {
    if (this.statusCode === 200) prepare(this);
    return write.apply(this, args);
  };
  http.ServerResponse.prototype.end = function (chunk, encoding, done) {
    if (typeof chunk === 'function') return this.end(undefined, undefined, chunk);
    if (typeof encoding === 'function') return this.end(chunk, undefined, encoding);
    if (this.statusCode === 200) prepare(this);
    if (this[wanted] !== true || this.writableEnded) return end.call(this, chunk, encoding, done);
    this[wanted] = false;
    const body = chunk === undefined || chunk === null ? Buffer.alloc(0) : Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
    return end.call(this, Buffer.concat([body, tag]), undefined, done);
  };
}

// The phone's own files come through your website's address, so normal security rules allow them.
function bringPhoneToWebsite() {
  const { request: realRequest } = http;
  const files = new Set(['mockphone.js', 'events', 'clear', 'problem']);
  const open = new Map(); // answers that are still open -> the server they belong to

  const bring = (req, res, server) => {
    const file = req.url.slice(PHONE_PATH.length).split('?')[0];
    if (!files.has(file) || !isFromThisComputer(req)) return res.writeHead(403).end();
    const up = realRequest({ host: '127.0.0.1', port, method: req.method, path: `/${file}`, headers: { ...req.headers, host: `127.0.0.1:${port}` } }, (down) => {
      res.writeHead(down.statusCode, down.headers);
      down.on('error', () => res.destroy());
      down.pipe(res);
    });
    up.on('error', () => res.destroy());
    open.set(res, server);
    res.on('close', () => { open.delete(res); up.destroy(); });
    req.pipe(up);
  };

  // A compressed page cannot be extended, and a page from the browser's memory has no phone.
  // So pages are asked for complete and uncompressed. Only real pages: images and data are untouched.
  const askForPlainPage = (req) => {
    const { 'sec-fetch-dest': dest, accept = '' } = req.headers;
    if (req.method !== 'GET' || !(dest === 'document' || (!dest && accept.includes('text/html')))) return;
    const skip = ['accept-encoding', 'if-none-match', 'if-modified-since'];
    for (const name of skip) delete req.headers[name];
    req.rawHeaders = req.rawHeaders.filter((_, i, all) => !skip.includes(all[i - (i % 2)].toLowerCase()));
  };

  for (const { prototype } of [http.Server, https.Server]) {
    const { emit, close } = prototype;
    prototype.emit = function (name, req, res, ...rest) {
      if (name === 'request' && isLocal(req.headers.host)) {
        if (req.url.startsWith(PHONE_PATH)) {
          bring(req, res, this);
          return true;
        }
        askForPlainPage(req);
      }
      return emit.call(this, name, req, res, ...rest);
    };
    // An open phone must not stop your server from closing, for example when it restarts after a change.
    prototype.close = function (...args) {
      for (const [res, server] of open) if (server === this) res.destroy();
      return close.apply(this, args);
    };
  }
}
