// A tiny project for the tests. It calls the real addresses of Twilio and WhatsApp, like any normal app.
import http from 'node:http';
import https from 'node:https';
import { gzipSync } from 'node:zlib';

const twilio = (form, path = '/2010-04-01/Accounts/ACtest/Messages.json') => new Promise((resolve, reject) => {
  const request = https.request({ hostname: 'api.twilio.com', path, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, async (response) => {
    let body = '';
    for await (const chunk of response) body += chunk;
    resolve({ status: response.statusCode, body: JSON.parse(body) });
  });
  request.on('error', reject);
  request.end(new URLSearchParams(form).toString());
});
const whatsapp = async (data) => {
  const response = await fetch('https://graph.facebook.com/v21.0/123/messages', { method: 'POST', body: JSON.stringify(data) });
  return { status: response.status, body: await response.json() };
};

const strict = { '/strict': "script-src 'nonce-abc123'", '/helmet': "default-src 'self'; script-src 'self'" };
const page = '<h1>Test page</h1>';
const length = String(page.length);
const forms = {
  '/object': { 'Content-Type': 'text/html', 'Content-Length': length },
  '/list': ['Content-Type', 'text/html', 'Content-Length', length],
  '/pairs': [['Content-Type', 'text/html'], ['Content-Length', length]],
};
const server = http.createServer(async (req, res) => {
  if (req.url === '/compressed') {
    const small = /gzip/.test(req.headers['accept-encoding']);
    res.writeHead(200, { 'Content-Type': 'text/html', ...(small && { 'Content-Encoding': 'gzip' }) });
    return res.end(small ? gzipSync('<h1>Test page</h1>') : '<h1>Test page</h1>');
  }
  if (req.url === '/remembered' && req.headers['if-none-match']) return res.writeHead(304).end();
  if (req.url === '/encoding') return res.end(`encoding: ${req.headers['accept-encoding']}`);
  if (req.url === '/close') {
    server.close(() => console.log('APP_CLOSED'));
    server.closeIdleConnections();
    return res.end();
  }
  if (forms[req.url]) return res.writeHead(200, forms[req.url]).end(page);
  if (req.url === '/hono') { // the length is not a header, like in @hono/node-server
    res._contentLength = page.length;
    return res.writeHead(200, { 'Content-Type': 'text/html' }).end(page);
  }
  if (strict[req.url]) res.setHeader('Content-Security-Policy', strict[req.url]);
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end('<h1>Test page</h1>');
  }
  let body = '';
  for await (const chunk of req) body += chunk;
  const { service, data, path } = JSON.parse(body);
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(await (service === 'twilio' ? twilio(data, path) : whatsapp(data))));
});
server.listen(0, () => console.log(`APP_PORT=${server.address().port}`));
