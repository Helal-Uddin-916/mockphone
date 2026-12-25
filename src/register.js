// Runs inside your project before your own code. It does two things while you build:
// 1. Calls to the SMS and WhatsApp services go to the virtual phone. Every other call is untouched.
// 2. Your pages get the phone in the corner, but only when they are opened on this computer.
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { HOSTS } from './services/hosts.js';

const port = Number(process.env.MOCKPHONE_PORT);
const SERVICES = new Set(HOSTS);

if (port && process.env.NODE_ENV !== 'production') {
  catchMessages();
  showPhoneOnPages();
  syncBuiltinESMExports();
}

function catchMessages() {
  const phonePath = (host, path) => `/service/${host}${path}`;

  const realRequest = https.request;
  https.request = function request(...args) {
    const [first, second] = args;
    const url = typeof first === 'string' ? new URL(first) : first instanceof URL ? first : null;
    const options = url ? (typeof second === 'object' ? second : {}) : first;
    const host = url?.hostname ?? options?.hostname ?? options?.host;
    if (!SERVICES.has(host)) return realRequest.apply(this, args);
    const path = url ? url.pathname + url.search : (options.path ?? '/');
    const onResponse = args.find((arg) => typeof arg === 'function');
    return http.request({ method: options.method, headers: { ...options.headers, host: `127.0.0.1:${port}` }, hostname: '127.0.0.1', port, path: phonePath(host, path) }, onResponse);
  };
  https.get = (...args) => {
    const request = https.request(...args);
    request.end();
    return request;
  };

  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
    if (!SERVICES.has(url.hostname)) return realFetch(input, init);
    const target = `http://127.0.0.1:${port}${phonePath(url.hostname, url.pathname + url.search)}`;
    return realFetch(input instanceof Request ? new Request(target, input) : target, init);
  };
}

function showPhoneOnPages() {
  const tag = Buffer.from(`\n<script src="http://127.0.0.1:${port}/mockphone.js" defer></script>\n`);
  const { write, end, writeHead } = http.ServerResponse.prototype;
  const wanted = Symbol('mockphone');

  const isLocal = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)(:\d+)?$/.test(host);
  const isPage = (type, encoding) => /^text\/html/i.test(String(type ?? '')) && !encoding;
  // Decides once per page, just before its headers leave, because the page becomes a little longer.
  const prepare = (res, passed) => {
    if (res[wanted] !== undefined || res.headersSent) return;
    const find = (name) => {
      const key = Object.keys(passed ?? {}).find((k) => k.toLowerCase() === name);
      return key ? passed[key] : res.getHeader(name);
    };
    const { method, headers } = res.req ?? {};
    res[wanted] = method === 'GET' && ['document', undefined].includes(headers?.['sec-fetch-dest']) && isLocal(headers?.host) && isPage(find('content-type'), find('content-encoding'));
    const length = Number(find('content-length'));
    if (!res[wanted] || !length) return;
    const key = Object.keys(passed ?? {}).find((k) => k.toLowerCase() === 'content-length');
    if (key) passed[key] = length + tag.length;
    else res.setHeader('Content-Length', length + tag.length);
  };

  http.ServerResponse.prototype.writeHead = function (status, ...rest) {
    const passed = rest.find((value) => value && typeof value === 'object' && !Array.isArray(value));
    if (status === 200) prepare(this, passed);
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
