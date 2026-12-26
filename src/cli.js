#!/usr/bin/env node
// Starts the virtual phone, then starts your project. Example: mockphone npm run dev
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readConfig } from './config.js';
import { startPhone } from './phone-server.js';

const [command, ...args] = process.argv.slice(2);
if (command === '--version' || command === '-v') {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  process.exit();
}
if (command === '--help' || command === '-h') {
  console.log(`MockPhone catches the SMS and WhatsApp messages of your project and shows them on a virtual phone.

  npx mockphone <command that starts your project>
  npx mockphone mcp   for AI coding tools: lets them read the phone (see the README)

Examples:

  npx mockphone npm run dev
  npx mockphone node server.js

Settings:

  MOCKPHONE_PORT   the port of the phone's own page (normally 4000)
  NODE_ENV         MockPhone is off when this is "production"

MSG91 templates, OpenWA-OTP or your own SMS company: describe them in mockphone.config.mjs, see the README.

More: https://github.com/Helal-Uddin-916/mockphone`);
  process.exit();
}
if (command === 'mcp' && !args.length) {
  await (await import('./mcp.js')).serve();
  process.exit();
}
if (!command) {
  console.log('Tell MockPhone how to start your project. Example:\n\n  npx mockphone npm run dev\n');
  process.exit(1);
}

const env = { ...process.env };
if (process.env.NODE_ENV === 'production') {
  console.log('MockPhone is off, because this is a live website. Messages go to real phones.');
} else {
  const own = await readConfig(process.cwd()).catch((error) => {
    console.error(`MockPhone did not start. There is a mistake in ${error.message}`);
    process.exit(1);
  });
  const port = await startPhone(Number(process.env.MOCKPHONE_PORT) || 4000, own);
  env.MOCKPHONE_HOSTS = own.map(({ host }) => host).join(',');
  env.MOCKPHONE_PORT = String(port);
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --import=${new URL('./register.js', import.meta.url).href}`.trim();
  console.log(`\n  MockPhone is on. Open your website and send an OTP.\n  The phone also has its own page: http://localhost:${port}${own.length ? `\n  From your config file: ${[...new Set(own.map(({ host, name = host }) => name))].join(', ')}` : ''}\n`);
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
