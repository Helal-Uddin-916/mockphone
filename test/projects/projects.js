// The small projects that the slow test makes. Each one is a login page with normal Twilio code.
// MockPhone is not mentioned in any of them.
const icon = '<link rel="icon" href="data:,">';
const json = (value) => JSON.stringify(value, null, 2);

const otpCode = `import twilio from 'twilio';

const client = twilio('AC' + '0'.repeat(32), 'no-key');
let otp;
export async function sendOtp() {
  otp = String(Math.floor(100000 + Math.random() * 900000));
  await client.messages.create({ to: '+919876543210', from: '+15005550006', body: 'Your OTP is ' + otp });
  return { sent: true };
}
export const checkOtp = (value) => ({ ok: value === otp });
`;

const reactForm = `import { useState } from 'react';

const post = async (url, data) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data ?? {}) })).json();
export default function Login() {
  const [otp, setOtp] = useState('');
  const [state, setState] = useState('start');
  return (
    <main>
      <h1>Login</h1>
      <button id="send" onClick={async () => { await post('/api/send'); setState('sent'); }}>Send OTP</button>
      <input name="otp" value={otp} onChange={(event) => setOtp(event.target.value)} />
      <button id="login" onClick={async () => setState((await post('/api/check', { otp })).ok ? 'Logged in' : 'Wrong OTP')}>Log in</button>
      <p id="state">{state}</p>
    </main>
  );
}
`;

const plainPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Login</title>${icon}</head><body>
<h1>Login</h1><button id="send">Send OTP</button><input name="otp"><button id="login">Log in</button><p id="state">start</p>
<script src="/page.js"></script></body></html>`;
const plainScript = `const $ = (selector) => document.querySelector(selector);
const post = async (url, data) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data ?? {}) })).json();
$('#send').onclick = async () => { await post('/api/send'); $('#state').textContent = 'sent'; };
$('#login').onclick = async () => { $('#state').textContent = (await post('/api/check', { otp: $('input').value })).ok ? 'Logged in' : 'Wrong OTP'; };
`;

const expressApi = `app.use(express.json());
app.post('/api/send', async (req, res) => res.json(await sendOtp()));
app.post('/api/check', (req, res) => res.json(checkOtp(req.body.otp)));
`;

export const projects = {
  'Next.js': {
    'package.json': json({ private: true, type: 'module', scripts: { dev: 'next dev' }, dependencies: { next: '^16.0.0', react: '^19.0.0', 'react-dom': '^19.0.0', twilio: '^6.0.0' } }),
    'app/layout.jsx': `export const metadata = { title: 'Login', icons: { icon: 'data:,' } };
export default function Layout({ children }) { return <html lang="en"><body>{children}</body></html>; }
`,
    'app/page.jsx': `'use client';\n${reactForm}`,
    'lib/otp.js': otpCode.replace('let otp;', '').replace('otp = String(', 'const otp = globalThis.otp = String(').replace('value === otp', 'value === globalThis.otp'),
    'app/api/send/route.js': `import { sendOtp } from '../../../lib/otp.js';\nexport const POST = async () => Response.json(await sendOtp());\n`,
    'app/api/check/route.js': `import { checkOtp } from '../../../lib/otp.js';\nexport const POST = async (request) => Response.json(checkOtp((await request.json()).otp));\n`,
  },

  'Vite with React, and a separate Express server': {
    'package.json': json({ private: true, type: 'module', scripts: { dev: 'concurrently --kill-others "node server.js" "vite --strictPort"' }, dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', express: '^5.0.0', twilio: '^6.0.0' }, devDependencies: { vite: '^8.0.0', '@vitejs/plugin-react': '^6.0.0', concurrently: '^9.0.0' } }),
    'vite.config.js': `import react from '@vitejs/plugin-react';
export default { plugins: [react()], server: { port: Number(process.env.PORT), proxy: { '/api': 'http://localhost:' + process.env.API_PORT } } };
`,
    'index.html': `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Login</title>${icon}</head><body><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>`,
    'main.jsx': `import { createRoot } from 'react-dom/client';\nimport Login from './Login.jsx';\ncreateRoot(document.getElementById('root')).render(<Login />);\n`,
    'Login.jsx': reactForm,
    'otp.js': otpCode,
    'server.js': `import express from 'express';\nimport { checkOtp, sendOtp } from './otp.js';\nconst app = express();\n${expressApi}app.listen(process.env.API_PORT);\n`,
  },

  'Express with helmet': {
    'package.json': json({ private: true, type: 'module', scripts: { dev: 'node server.js' }, dependencies: { express: '^5.0.0', helmet: '^8.0.0 || ^9.0.0', twilio: '^6.0.0' } }),
    'public/index.html': plainPage,
    'public/page.js': plainScript,
    // It also asks for delivery reports, and Twilio's own library checks their signature.
    'otp.js': otpCode.replace("body: ", "statusCallback: 'http://localhost:' + process.env.PORT + '/reports?shop=1', body: "),
    // Stricter than normal helmet: also no styles inside the page.
    'server.js': `import express from 'express';
import helmet from 'helmet';
import twilio from 'twilio';
import { checkOtp, sendOtp } from './otp.js';
const app = express();
app.use(helmet({ contentSecurityPolicy: { directives: { styleSrc: ["'self'"] } } }));
app.use(express.static('public'));
const reports = [];
app.post('/reports', express.urlencoded({ extended: false }), twilio.webhook('no-key'), (req, res) => { reports.push(req.body.MessageStatus); res.end(); });
app.get('/reports', (req, res) => res.json(reports));
${expressApi}app.listen(process.env.PORT);
`,
  },

  Hono: {
    'package.json': json({ private: true, type: 'module', scripts: { dev: 'node server.js' }, dependencies: { hono: '^5.0.0', '@hono/node-server': '^2.0.0', twilio: '^6.0.0' } }),
    'otp.js': otpCode,
    'server.js': `import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { checkOtp, sendOtp } from './otp.js';
const app = new Hono();
app.get('/', (c) => c.html(${JSON.stringify(plainPage)}));
app.get('/page.js', (c) => c.body(${JSON.stringify(plainScript)}, 200, { 'Content-Type': 'text/javascript' }));
app.post('/api/send', async (c) => c.json(await sendOtp()));
app.post('/api/check', async (c) => c.json(checkOtp((await c.req.json()).otp)));
serve({ fetch: app.fetch, port: Number(process.env.PORT) });
`,
  },

  NestJS: {
    'package.json': json({ private: true, type: 'module', scripts: { dev: 'nest start --watch' }, dependencies: { '@nestjs/common': '^12.0.0', '@nestjs/core': '^12.0.0', '@nestjs/platform-express': '^12.0.0', 'reflect-metadata': '^0.2.0', rxjs: '^7.0.0', twilio: '^6.0.0' }, devDependencies: { '@nestjs/cli': '^12.0.0', '@types/node': '^22.0.0', typescript: '^5.0.0 || ^6.0.0' } }),
    'nest-cli.json': json({ sourceRoot: 'src' }),
    'tsconfig.json': json({ compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext', target: 'es2023', outDir: 'dist', rootDir: 'src', types: ['node'], experimentalDecorators: true, emitDecoratorMetadata: true, skipLibCheck: true, allowJs: true } }),
    'src/otp.js': otpCode,
    'src/main.ts': `import 'reflect-metadata';
import { Body, Controller, Get, Header, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { checkOtp, sendOtp } from './otp.js';

@Controller()
class LoginController {
  @Get() @Header('Content-Type', 'text/html') page() { return ${JSON.stringify(plainPage)}; }
  @Get('page.js') @Header('Content-Type', 'text/javascript') script() { return ${JSON.stringify(plainScript)}; }
  @Post('api/send') send() { return sendOtp(); }
  @Post('api/check') check(@Body() body: any) { return checkOtp(body.otp); }
}
@Module({ controllers: [LoginController] })
class AppModule {}

const app = await NestFactory.create(AppModule);
await app.listen(process.env.PORT ?? 3000);
`,
  },
};
