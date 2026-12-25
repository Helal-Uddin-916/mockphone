#!/usr/bin/env node
// Starts the virtual phone, then starts your project. Example: mockphone npm run dev
import { spawn } from 'node:child_process';
import { startPhone } from './phone-server.js';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.log('Tell MockPhone how to start your project. Example:\n\n  npx mockphone npm run dev\n');
  process.exit(1);
}

const env = { ...process.env };
if (process.env.NODE_ENV === 'production') {
  console.log('MockPhone is off, because this is a live website. Messages go to real phones.');
} else {
  const port = await startPhone(Number(process.env.MOCKPHONE_PORT) || 4000);
  env.MOCKPHONE_PORT = String(port);
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --import=${new URL('./register.js', import.meta.url).href}`.trim();
  console.log(`\n  MockPhone is on. Open your website and send an OTP.\n  The phone also has its own page: http://localhost:${port}\n`);
}

// Windows needs a shell to find commands like npm, and a shell needs quotes around names with spaces.
const windows = process.platform === 'win32';
const quoted = (text) => (/^[\w./:\\@=-]+$/.test(text) ? text : `"${text.replaceAll('"', '\\"')}"`);
const child = windows
  ? spawn([command, ...args].map(quoted).join(' '), { stdio: 'inherit', env, shell: true })
  : spawn(command, args, { stdio: 'inherit', env });
child.on('error', (error) => {
  console.error(`MockPhone could not start "${command}": ${error.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => process.exit(signal ? 1 : code));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { if (!windows) child.kill(signal); }); // Windows stops the project by itself
