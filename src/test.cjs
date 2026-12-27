// For automatic tests, for example with Playwright: import { waitForMessage, waitForOtp } from 'mockphone/test'
// This is a .cjs file, so it works with both import and require in every supported Node version.
const CHECK_EVERY = 100; // milliseconds

const pause = (time) => new Promise((resolve) => setTimeout(resolve, time));

/** Waits for a new OTP and returns it. See test.d.ts for the options. */
exports.waitForOtp = async function waitForOtp(to, options) {
  return (await waitFor('waitForOtp', to, options)).code;
};

/** Waits for a new message, with or without an OTP, and returns all of it. */
exports.waitForMessage = async function waitForMessage(to, options) {
  return waitFor('waitForMessage', to, options);
};

async function waitFor(name, to, { app, after = Date.now(), timeout = 10_000, port = Number(process.env.MOCKPHONE_PORT) || 4000 } = {}) {
  if (!to) throw new TypeError(`${name} needs a phone number, like ${name}('+919876543210').`);
  const wanted = (message) => name === 'waitForMessage' || message.code;
  const since = Number(after); // also takes a Date
  if (Number.isNaN(since)) throw new TypeError('"after" must be a time, like Date.now().');

  let problem = null;
  const phone = `http://127.0.0.1:${port}`;
  const ask = async (filter) => {
    let response;
    try {
      response = await fetch(`${phone}/messages?${new URLSearchParams(filter)}`, { signal: AbortSignal.timeout(2000) });
    } catch {
      return null; // not started yet
    }
    const answer = await response.json().catch(() => null);
    if (response.status === 400 && answer?.message) throw new Error(`${name}: ${answer.message}`);
    if (!response.ok || !Array.isArray(answer)) throw new Error(`${name}: the program on ${phone} is not MockPhone, or it is an old version. Look at the address that MockPhone shows in the terminal and pass its port, like { port: 4001 }.`);
    if (filter.to) problem = response.headers.get('x-mockphone-problem');
    return answer;
  };

  const end = Date.now() + timeout;
  const filter = { to, ...(app && { app }) };
  let found = null;
  do {
    found = await ask(filter);
    const fresh = found?.find((message) => wanted(message) && message.time > since); // newest first
    if (fresh) return fresh;
    await pause(Math.min(CHECK_EVERY, Math.max(0, end - Date.now())));
  } while (Date.now() < end);

  throw new Error(`No new ${name === 'waitForOtp' ? 'OTP' : 'message'} came to ${to}${app ? ` by ${app}` : ''} in ${timeout / 1000} seconds.\n${advice(found, found && (await ask({})), { app, since, phone, problem, wanted })}`);
}

/** Says what to check, from what the phone did receive. */
function advice(mine, all, { app, since, phone, problem, wanted }) {
  if (!all) return `MockPhone is not running on ${phone}.\n- Start your project with it: npx mockphone npm run dev\n- If the terminal shows another port, pass it, like { port: 4001 }.`;
  const tips = [];
  if (problem) tips.push(`"Test a problem" is on for this number: ${{ late: 'messages come 10 seconds late, so wait longer, like { timeout: 20000 }', lost: 'messages are not delivered', off: 'the phone is switched off', swapped: 'the first message waits until you send again', refused: 'the SMS company refuses to send' }[problem]}. Choose "Normal" on the phone to turn it off.`);
  const before = mine.find(wanted);
  const isNew = (message) => message.time > since;
  if (before) tips.push(`${before.code ? 'An OTP' : 'A message'} came ${((since - before.time) / 1000).toFixed(1)} seconds before you started waiting. If that is the one you want, save the time before you click: const start = Date.now(); then use { after: start }.`);
  if (mine.some((message) => !message.code && isNew(message))) tips.push('A message came, but it has no code with 4 to 8 digits.');
  const others = new Set(all.filter((message) => isNew(message) && !mine.includes(message) && !mine.some(({ id }) => id === message.id)).map((message) => `${message.to} (${message.app})`));
  if (others.size) tips.push(`New messages came to: ${[...others].join(', ')}. Is the number${app ? ' or the app' : ''} right?`);
  if (!tips.length) tips.push('Did your test really send the message? Look for an error on the page and in the terminal of your project.');
  return tips.map((tip) => `- ${tip}`).join('\n');
}
