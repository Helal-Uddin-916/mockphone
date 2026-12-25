// Checks that a call which MockPhone cannot catch is stopped, and never reaches the real service.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sendsMessages } from '../src/services/hosts.js';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
// The guard is a second safety: if MockPhone fails here, the test still calls nobody.
const guard = new URL('./projects/guard.js', import.meta.url).href;
const folder = mkdtempSync(path.join(os.tmpdir(), 'mockphone-missed-'));
after(() => rmSync(folder, { recursive: true, force: true }));
// The code goes into a file, because a command on Windows ends at the first new line.
function run(code) {
  const program = path.join(folder, 'program.mjs');
  writeFileSync(program, code);
  return spawnSync(process.execPath, [file('../src/cli.js'), process.execPath, program], {
    encoding: 'utf8', timeout: 15_000, env: { ...process.env, MOCKPHONE_PORT: '4770', NODE_OPTIONS: `--import=${guard}` },
  });
}

test('calls that are not caught are stopped with a clear message', () => {
  const { stdout, stderr } = run(`
    import http2 from 'node:http2'; import https from 'node:https'; import tls from 'node:tls'; import { connect } from 'node:tls';
    const said = (name, thing) => new Promise((resolve) => thing.on('error', (error) => { console.log(name, error.code); resolve(); }));
    await said('http2', http2.connect('https://api.twilio.com'));
    await said('tls', tls.connect({ host: 'graph.facebook.com', port: 443 }));
    await said('import', connect(443, 'control.msg91.com'));
    await said('proxy', tls.connect({ host: '127.0.0.1', port: 9, servername: 'verify.twilio.com' }));
    await said('region', https.get('https://api.dublin.ie1.twilio.com/'));
    await fetch('https://api.sydney.au1.twilio.com/').catch((error) => console.log('fetch', error.cause.code));
    process.exit();
  `);
  for (const way of ['http2', 'tls', 'import', 'proxy', 'region', 'fetch']) assert.match(stdout, new RegExp(`^${way} MOCKPHONE_STOPPED$`, 'm'), stdout + stderr);
  assert.match(stderr, /MockPhone stopped a call to api\.twilio\.com, so no real message is sent/);
  assert.doesNotMatch(stderr, /STOPPED: a real call/);
});

test('other addresses are not touched', () => {
  for (const host of ['api.twilio.com', 'verify.twilio.com', 'graph.facebook.com', 'control.msg91.com', 'api.dublin.ie1.twilio.com']) assert.equal(sendsMessages(host), true, host);
  for (const host of [undefined, 'www.twilio.com', 'video.twilio.com', 'twilio.com', 'api.twilio.com.myshop.example', 'myapi.twilio.com', 'www.facebook.com', 'api.myshop.example']) assert.equal(sendsMessages(host), false, String(host));
  const { stdout } = run(`
    import tls from 'node:tls';
    tls.connect({ host: '127.0.0.1', port: 9 }).on('error', (error) => { console.log('normal', error.code); process.exit(); });
  `);
  assert.match(stdout, /^normal ECONNREFUSED$/m);
});
