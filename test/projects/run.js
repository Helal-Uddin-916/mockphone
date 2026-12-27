// The slow test: makes small real projects, starts them with MockPhone and logs in with a real browser.
// It needs the internet (to install the projects) and Chrome. Run it with: npm run test:projects
// Only one project: npm run test:projects -- next     Another browser: MOCKPHONE_BROWSER=/path/to/chromium
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projects } from './projects.js';

const windows = process.platform === 'win32';
const cli = fileURLToPath(new URL('../../src/cli.js', import.meta.url));
const guard = new URL('./guard.js', import.meta.url).href;
const wanted = process.argv[2]?.toLowerCase() ?? '';
const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mockphone-projects-')));

function install(cwd) {
  const { status, stdout, stderr } = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd, shell: windows, encoding: 'utf8' });
  if (status !== 0) throw new Error(`npm install failed:\n${stdout}${stderr}`);
}

async function make(name, files) {
  const cwd = path.join(folder, name.toLowerCase().replace(/[^a-z]+/g, '-'));
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
    await writeFile(path.join(cwd, file), text);
  }
  install(cwd);
  return cwd;
}

const freePort = () => new Promise((resolve) => {
  const server = net.createServer().listen(0, () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

/** With the guard, and without settings of this computer that could send a call somewhere else. */
function safeEnv(more) {
  const env = { ...process.env, ...more, NODE_OPTIONS: `--import=${guard}`, NEXT_TELEMETRY_DISABLED: '1' };
  for (const name of Object.keys(env)) if (/^((https?|all)_proxy|node_env)$/i.test(name)) delete env[name];
  return env;
}

async function start(cwd) {
  const [port, apiPort, phonePort] = [await freePort(), await freePort(), await freePort()];
  const env = safeEnv({ PORT: port, API_PORT: apiPort, MOCKPHONE_PORT: phonePort });
  const child = spawn(process.execPath, [cli, 'npm', 'run', 'dev'], { cwd, env, detached: !windows });
  const project = { url: `http://localhost:${port}`, output: '' };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { project.output += data; });
  project.stop = () => {
    if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
    else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* it already stopped */ }
  };
  for (let i = 0; i < 240; i++) {
    const ready = await fetch(project.url, { signal: AbortSignal.timeout(30_000) }).then((response) => response.ok, () => false);
    if (ready) return project;
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  project.stop();
  throw new Error(`The project did not start:\n${project.output}`);
}

async function openBrowser() {
  await writeFile(path.join(folder, 'package.json'), '{"private":true,"dependencies":{"playwright-core":"^1.60.0"}}');
  install(folder);
  const { chromium } = createRequire(path.join(folder, 'package.json'))('playwright-core');
  if (process.env.MOCKPHONE_BROWSER) return chromium.launch({ executablePath: process.env.MOCKPHONE_BROWSER });
  return chromium.launch({ channel: 'chrome' }).catch((error) => {
    throw new Error(`Chrome could not start. Install Google Chrome, or set MOCKPHONE_BROWSER to another Chromium browser.\n${error.message}`);
  });
}

/** Opens the page, sends an OTP, clicks "Use code" and logs in. */
async function login(browser, project) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(project.url);
    await page.locator('mock-phone .open').waitFor();
    await page.click('#send');
    await page.locator('mock-phone .use').last().click();
    const code = (await page.locator('mock-phone .text').last().textContent()).match(/\d{6}/)[0];
    assert.equal(await page.inputValue('input[name="otp"]'), code, '"Use code" fills the box');
    assert.equal(await page.locator('mock-phone .phone').evaluate((phone) => getComputedStyle(phone).position), 'fixed', 'the phone has its styles');
    await page.click('#login');
    await page.getByText('Logged in').waitFor();
    assert.deepEqual(errors, [], 'the browser shows no errors');
    assert.doesNotMatch(project.output, /STOPPED: a real call/);
  } finally {
    await context.close();
  }
}

/** The login before this sent one OTP with a StatusCallback. The project keeps only reports with a right signature. */
async function reportsArrive(project) {
  let reports;
  for (let i = 0; i < 30 && reports?.length !== 2; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    reports = await (await fetch(`${project.url}/reports`)).json();
  }
  assert.deepEqual(reports, ['sent', 'delivered']);
}

/** Opens 8 tabs, like a developer who never closes any. Only the last one is looked at. */
async function manyTabs(browser, project) {
  const context = await browser.newContext();
  try {
    // An automatic browser says that every tab is looked at. So each tab is told when it is hidden.
    await context.addInitScript(() => {
      let hidden = false;
      Object.defineProperty(document, 'hidden', { get: () => hidden });
      window.look = (at) => { hidden = !at; document.dispatchEvent(new Event('visibilitychange')); };
    });
    const tabs = [];
    for (let i = 0; i < 8; i++) {
      await tabs.at(-1)?.evaluate(() => window.look(false));
      const tab = await context.newPage();
      await tab.goto(project.url, { timeout: 10_000 });
      await tab.locator('mock-phone').waitFor({ state: 'attached', timeout: 10_000 });
      tabs.push(tab);
    }
    await tabs[7].click('#send');
    await tabs[7].locator('mock-phone .use').last().waitFor();
    const text = await tabs[7].locator('mock-phone .text').last().textContent();
    // Back to the first tab: it connects again and shows the message it missed.
    assert.equal(await tabs[0].getByText(text).count(), 0, 'a hidden tab is not connected');
    await tabs[7].evaluate(() => window.look(false));
    await tabs[0].evaluate(() => window.look(true));
    await tabs[0].getByText(text).waitFor({ timeout: 10_000 });
  } finally {
    await context.close();
  }
}

/** The example shop, exactly as it is in this repo, but without starting MockPhone a second time. */
async function makeShop() {
  const cwd = path.join(folder, 'shop');
  await cp(fileURLToPath(new URL('../../example', import.meta.url)), cwd, { recursive: true, filter: (file) => !file.includes('node_modules') });
  const about = JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8'));
  about.scripts.dev = 'node server.js';
  delete about.devDependencies;
  await writeFile(path.join(cwd, 'package.json'), JSON.stringify(about));
  install(cwd);
  return cwd;
}

/** Logs in to the shop with one number, in all four ways, and checks how the phone shows the number. */
async function shopLogin(browser, project, typed, shown) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(10_000);
  try {
    const page = await context.newPage();
    for (const app of ['sms', 'whatsapp', 'verify', 'msg91']) {
      await page.goto(project.url);
      await page.fill('#mobile', typed);
      await page.click(`button[value="${app}"]`);
      await page.locator('#otp').waitFor();
      await page.locator('mock-phone .use').last().click();
      assert.equal(await page.locator('mock-phone #number option:checked').textContent(), shown);
      await page.click('#otp-step button');
      await page.getByText('You are logged in').waitFor();
    }
    if (process.env.MOCKPHONE_PICTURES) await page.screenshot({ path: path.join(process.env.MOCKPHONE_PICTURES, `shop-${shown.replace(/\W/g, '')}.png`) });
    assert.doesNotMatch(project.output, /STOPPED: a real call/);
  } finally {
    await context.close();
  }
}

/** Runs the real Playwright three times in a row. MockPhone is installed like a developer gets it: as a package. */
async function playwright(cwd) {
  const repo = fileURLToPath(new URL('../..', import.meta.url));
  const pack = spawnSync('npm', ['pack', '--silent', '--pack-destination', folder], { cwd: repo, shell: windows, encoding: 'utf8' });
  if (pack.status !== 0) throw new Error(`npm pack failed:\n${pack.stderr}`);
  const about = JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8'));
  about.devDependencies = { '@playwright/test': '^1.60.0', mockphone: `file:${path.join(folder, pack.stdout.trim())}` };
  await writeFile(path.join(cwd, 'package.json'), JSON.stringify(about));
  for (const file of ['login.spec.js', 'playwright.config.js']) await cp(fileURLToPath(new URL(`./playwright/${file}`, import.meta.url)), path.join(cwd, file));
  install(cwd);
  const env = safeEnv({ PORT: await freePort(), MOCKPHONE_PORT: await freePort() });
  const run = spawn('npx', ['playwright', 'test', '--repeat-each=3', '--trace', 'off'], { cwd, env, shell: windows });
  let output = '';
  for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { output += data; });
  const code = await new Promise((resolve) => { run.on('close', resolve); });
  assert.equal(code, 0, output);
  assert.match(output, /12 passed/);
  assert.doesNotMatch(output, /STOPPED: a real call/);
  if (process.env.MOCKPHONE_DEBUG) console.log(output);
}

/** Turns on every problem with the menu on the phone, and looks at what a person sees. */
async function shopProblems(browser, project) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(10_000);
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    const phone = page.locator('mock-phone');
    const picture = (name) => process.env.MOCKPHONE_PICTURES && page.screenshot({ path: path.join(process.env.MOCKPHONE_PICTURES, `problem-${name}.png`) });
    const send = async () => {
      await page.goto(project.url);
      await page.fill('#mobile', '90000 00001');
      await page.click('button[value="sms"]');
      await page.locator('#otp').waitFor(); // the shop always sees a normal answer
    };
    const choose = async (problem) => {
      await phone.locator('#problem').selectOption({ label: problem });
      await phone.locator('.alert').filter({ hasText: problem === 'Normal' ? '' : 'Problem is on' }).waitFor({ state: problem === 'Normal' ? 'hidden' : 'visible' });
    };
    const texts = phone.locator('.text');
    await send();
    await texts.first().waitFor();
    await choose('OTP is not delivered');
    await send();
    await phone.getByText('Problem is on: messages are not delivered. 1 message was stopped.').waitFor();
    assert.equal(await texts.count(), 1);
    await picture('lost');
    await choose('Phone is switched off');
    await send();
    await phone.locator('.empty').getByText('This phone is switched off.').waitFor();
    assert.equal(await texts.count(), 0);
    await picture('off');
    await choose('OTP comes late');
    const start = Date.now();
    await send();
    await phone.getByText('1 message is on its way.').waitFor();
    assert.equal(await texts.count(), 1);
    await picture('late');
    await texts.nth(1).waitFor({ timeout: 13_000 });
    assert.ok(Date.now() - start >= 9500, 'the late OTP comes late');
    await choose('Normal');
    await send();
    await texts.nth(2).waitFor();
    await choose('Old OTP comes last');
    await send();
    await phone.getByText('1 message is waiting. Send again on your page.').waitFor();
    assert.equal(await texts.count(), 3);
    await picture('swapped');
    await send();
    await texts.nth(4).waitFor();
    const codes = await phone.locator('.use').allTextContents();
    assert.notEqual(codes.at(-1), codes.at(-2));
    assert.deepEqual(errors, []);
    await choose('Too many requests');
    await page.goto(project.url);
    await page.fill('#mobile', '90000 00001');
    await page.click('button[value="sms"]');
    await page.getByText('Too many messages. Try again in a few minutes.').waitFor();
    await phone.getByText('Problem is on: the SMS company refuses to send. 1 message was stopped.').waitFor();
    assert.equal(await texts.count(), 5);
    await picture('refused');
  } finally {
    await context.close();
  }
}

/** Opens the website in site/ and uses the phone on it. It has no server. */
async function website(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(10_000);
  try {
    const page = await context.newPage();
    const errors = [];
    const calls = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => { if (/^http/.test(request.url())) calls.push(request.url()); });
    await page.goto(new URL('../../site/index.html', import.meta.url).href);
    const phone = page.locator('mock-phone');
    for (const way of ['Send OTP by SMS', 'Send on WhatsApp']) {
      await page.getByRole('button', { name: way }).click();
      await phone.locator('.use').last().click();
      if (process.env.MOCKPHONE_PICTURES) await page.screenshot({ path: path.join(process.env.MOCKPHONE_PICTURES, 'site.png') });
      await page.getByRole('button', { name: 'Log in', exact: true }).click();
      await page.getByText('You are logged in').waitFor();
      await page.getByRole('button', { name: 'Try again' }).click();
    }
    const left = async () => (await phone.locator('.phone').boundingBox()).x < 640;
    assert.equal(await left(), false);
    await phone.getByRole('button', { name: 'Move phone to the left' }).click();
    assert.equal(await left(), true);
    await page.reload();
    await phone.getByRole('button', { name: 'Open virtual phone' }).click();
    assert.equal(await left(), true, 'it stays there after a reload');
    await phone.getByRole('button', { name: 'Move phone to the right' }).click();
    await page.getByRole('button', { name: 'Send OTP by SMS' }).click();
    await page.getByRole('button', { name: 'Change number' }).click();
    await phone.locator('#problem').selectOption({ label: 'OTP is not delivered' });
    await page.getByRole('button', { name: 'Send OTP by SMS' }).click();
    await phone.getByText('1 message was stopped.').waitFor();
    await phone.locator('#problem').selectOption({ label: 'Old OTP comes last' });
    const texts = phone.locator('.text');
    const before = await texts.count();
    await page.getByRole('button', { name: 'Send again' }).click();
    await phone.getByText('1 message is waiting. Send again on your page.').waitFor();
    await page.getByRole('button', { name: 'Send again' }).click();
    await texts.nth(before + 1).waitFor();
    await phone.locator('.use').last().click();
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.getByText('Wrong OTP. You asked for more than one, so try the other one.').waitFor();
    if (process.env.MOCKPHONE_PICTURES) await page.screenshot({ path: path.join(process.env.MOCKPHONE_PICTURES, 'site-swapped.png') });
    await phone.locator('.use').nth(before).click();
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.getByText('You are logged in').waitFor();
    await page.getByRole('button', { name: 'Try again' }).click();
    await phone.locator('#problem').selectOption({ label: 'Too many requests' });
    await page.getByRole('button', { name: 'Send OTP by SMS' }).click();
    await page.getByText('We cannot send an OTP right now.').waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(calls, [], 'the website calls nobody');
  } finally {
    await context.close();
  }
}

async function shopRefuses(browser, project, typed) {
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  try {
    await page.goto(project.url);
    await page.fill('#mobile', typed);
    await page.click('button[value="sms"]');
    await page.getByText('Enter 10 digits, or a number with + and the country code.').waitFor();
  } finally {
    await page.close();
  }
}

let failed = 0;
let browser;
async function check(name, action) {
  try {
    await action();
    console.log(`ok      ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAILED  ${name}\n${error.message}\n`);
  }
}

try {
  browser = await openBrowser();
  for (const [name, files] of Object.entries(projects)) {
    if (!name.toLowerCase().includes(wanted)) continue;
    let project;
    await check(`${name}: installs and starts`, async () => { project = await start(await make(name, files)); });
    if (!project) continue;
    await check(`${name}: the phone appears, an OTP arrives, "Use code" fills the box, no errors`, () => login(browser, project));
    if (name.includes('helmet')) await check(`${name}: Twilio's own library accepts the delivery reports`, () => reportsArrive(project));
    await check(`${name}: 8 open tabs still load`, () => manyTabs(browser, project));
    if (process.env.MOCKPHONE_DEBUG) console.log(project.output);
    project.stop();
  }
  if ('website'.includes(wanted)) await check('Website: the phone works on the page', () => website(browser));
  if ('example shop'.includes(wanted)) {
    let shop;
    await check('Example shop: installs and starts', async () => { shop = await start(await makeShop()); });
    if (shop) {
      for (const [typed, shown] of [['98765 43210', '98765 43210'], ['+1 555 867 5310', '+1 5558675310'], ['+44 7700 900123', '+44 7700900123'], ['+971 50 123 4567', '+971 501234567']]) {
        await check(`Example shop: ${typed} logs in by SMS, WhatsApp, Twilio Verify and MSG91`, () => shopLogin(browser, shop, typed, shown));
      }
      await check('Example shop: 12345 is refused', () => shopRefuses(browser, shop, '12345'));
      await check('Example shop: every problem in the menu works', () => shopProblems(browser, shop));
      shop.stop();
      await check('Example shop: a Playwright test logs in 3 times in a row by SMS, WhatsApp, Twilio Verify and MSG91', () => playwright(path.join(folder, 'shop')));
    }
  }
} finally {
  await browser?.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);
