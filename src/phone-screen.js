// The phone you see in the browser. It lives in its own shadow root, so your website's styles cannot break it.
(() => {
  if (window.__mockphone) return;
  window.__mockphone = true;
  const server = new URL('.', document.currentScript.src).href.replace(/\/$/, ''); // the folder that this file came from
  const ownPage = document.documentElement.dataset.mockphone === 'page';

  const host = document.createElement('mock-phone');
  const root = host.attachShadow({ mode: 'open' });
  // Added this way, the styles also work on pages with strict style rules.
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
:host { all: initial; --shell: #252a36; --screen: #fff; --ink: #1b2030; --soft: #626a7d; --line: #e4e7ee; --bubble: #edeff4; --sms: #3547c4; --wall: #e6f1ea; --wa: #12694a; --card: #fff;
  color-scheme: light; font: 400 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", sans-serif; }
@media (prefers-color-scheme: dark) {
  :host { --shell: #3b4252; --screen: #171b25; --ink: #eceef4; --soft: #a0a8ba; --line: #2c3241; --bubble: #272d3b; --sms: #a5b0ff; --wall: #12241d; --wa: #6fd3a8; --card: #21382e; color-scheme: dark; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
button, select { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
button:focus-visible, select:focus-visible { outline: 2px solid var(--sms); outline-offset: 2px; }
.open { position: fixed; right: 20px; bottom: 20px; width: 54px; height: 54px; border-radius: 50%; background: var(--shell); color: #fff; z-index: 2147483646; display: grid; place-items: center; }
.count { position: absolute; top: -4px; right: -4px; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px; background: #c62f3b; color: #fff; font-size: 12px; font-weight: 600; line-height: 22px; text-align: center; }
.phone { position: fixed; right: 20px; bottom: 20px; width: 304px; max-width: calc(100vw - 24px); height: min(560px, calc(100vh - 40px)); background: var(--screen); color: var(--ink); border: 9px solid var(--shell); border-radius: 38px; z-index: 2147483647; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 18px 44px rgb(20 26 44 / .28); animation: up .28s cubic-bezier(.2, .8, .3, 1); }
@keyframes up { from { transform: translateY(40px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .phone { animation: none; } }
@media (max-width: 640px) { .phone:not(.page) { right: 12px; bottom: 12px; height: min(430px, 64vh); border-width: 7px; border-radius: 30px; } }
.page { position: static; margin: 24px auto; animation: none; }
.top { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px 4px 20px; font-size: 13px; font-weight: 600; }
.label { margin: 0; padding: 5px 16px; background: var(--bubble); color: var(--ink); font-size: 12px; text-align: center; }
.left .open, .left .phone:not(.page) { right: auto; left: 20px; }
.move, .close { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; }
.move { margin-left: auto; }
.move:hover, .close:hover { background: var(--bubble); }
.who { padding: 8px 16px; }
.who label { display: block; font-size: 12px; color: var(--soft); }
.who select { width: 100%; padding: 2px 0; font-size: 17px; font-weight: 600; background: var(--screen); }
.problem { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 16px 6px; font-size: 12px; color: var(--soft); }
.problem select { max-width: 170px; padding: 4px 6px; border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--screen); }
.alert { margin: 0; padding: 7px 16px; background: #ffe2a8; color: #4a3000; font-size: 12px; font-weight: 600; }
.tabs { display: flex; border-bottom: 1px solid var(--line); padding: 0 8px; }
.tabs button { flex: 1; padding: 9px 4px; color: var(--soft); border-bottom: 2px solid transparent; }
.tabs button[aria-selected="true"] { color: var(--ink); font-weight: 600; border-bottom-color: currentColor; }
.list { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.list.whatsapp { background: var(--wall); }
.msg { max-width: 92%; align-self: flex-start; }
.from { font-size: 12px; color: var(--soft); margin: 0 0 4px 4px; }
.text { background: var(--bubble); border-radius: 4px 16px 16px 16px; padding: 10px 12px; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.whatsapp .text { background: var(--card); }
.time { font-size: 11px; color: var(--soft); margin: 4px 0 0 4px; }
.hint { font-size: 11px; color: var(--soft); margin: 2px 0 0 4px; }
.hint.bad { color: var(--ink); font-weight: 600; }
.use { margin-top: 8px; padding: 7px 14px; border: 1px solid currentColor; border-radius: 18px; color: var(--sms); font-weight: 600; }
.whatsapp .use { color: var(--wa); }
.list.off { background: #0c0e13; }
.off .empty { color: #c3c9d6; }
.empty { margin: auto; text-align: center; color: var(--soft); padding: 0 12px; }
.clear { padding: 11px; font-size: 13px; color: var(--soft); border-top: 1px solid var(--line); }
.clear:hover { color: var(--ink); }
`);
  root.adoptedStyleSheets = [styles];
  root.innerHTML = `
<button class="open" type="button" aria-label="Open virtual phone">
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.5 18.5h3"/></svg>
  <span class="count" hidden></span>
</button>
<section class="phone" aria-label="Virtual phone" hidden>
  <div class="top"><span class="clock"></span><button class="move" type="button"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8h12M5 5L2 8l3 3M11 5l3 3-3 3"/></svg></button><button class="close" type="button" aria-label="Close virtual phone"><svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13"/></svg></button></div>
  <p class="label">Virtual phone: no real messages are sent</p>
  <div class="who"><label for="number">This phone's number</label><select id="number"></select></div>
  <div class="problem"><label for="problem">Test a problem</label><select id="problem"><option value="">Normal</option><option value="late">OTP comes late</option><option value="lost">OTP is not delivered</option><option value="off">Phone is switched off</option><option value="swapped">Old OTP comes last</option><option value="refused">Too many requests</option></select></div>
  <p class="alert" role="status" hidden></p>
  <div class="tabs" role="tablist"><button type="button" role="tab" data-app="sms">SMS</button><button type="button" role="tab" data-app="whatsapp">WhatsApp</button></div>
  <div class="list" role="log" aria-live="polite" tabindex="0"></div>
  <button class="clear" type="button">Delete all messages</button>
</section>`;

  const $ = (selector) => root.querySelector(selector);
  const phone = $('.phone');
  let messages = [];
  let states = {}; // for each number: the problem that is on, and how many messages were stopped or are still coming
  let number = null;
  let app = 'sms';
  let unread = 0;

  // Country codes have 1, 2 or 3 digits. These are all with 1 or 2, every other one has 3.
  // The list: https://www.itu.int/dms_pub/itu-t/opb/sp/t-sp-e.164d-2016-pdf-e.pdf
  const countryCode = /^\+(1|7|2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|\d{3})/;
  /** +919876543210 -> 98765 43210, and +15558675310 -> +1 5558675310 */
  const spaced = (full) => (full.startsWith('+91') ? `${full.slice(3, 8)} ${full.slice(8)}` : full.replace(countryCode, '$& '));
  const clock = (time) => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  function show(open) {
    phone.hidden = !open;
    $('.open').hidden = open;
    if (open) unread = 0;
    draw();
  }

  function draw() {
    $('.clock').textContent = clock(Date.now());
    $('.count').hidden = unread === 0;
    $('.count').textContent = unread;
    const busy = Object.keys(states).filter((to) => states[to].problem || states[to].coming);
    const numbers = [...new Set([...messages.map((message) => message.to).reverse(), ...busy])];
    if (!numbers.includes(number)) number = numbers[0] ?? null;
    $('.who').hidden = !number;
    $('#number').replaceChildren(...numbers.map((full) => new Option(spaced(full), full, false, full === number)));
    for (const tab of root.querySelectorAll('[role="tab"]')) tab.setAttribute('aria-selected', String(tab.dataset.app === app));
    $('.clear').hidden = messages.length === 0;
    const { problem, stopped = 0, coming = 0 } = states[number] ?? {};
    $('.problem').hidden = !number;
    $('#problem').value = problem ?? '';
    const count = (n, one, more) => (n === 0 ? '' : n === 1 ? ` 1 message ${one}.` : ` ${n} messages ${more}.`);
    const alerts = { late: 'Problem is on: messages come 10 seconds late.', lost: 'Problem is on: messages are not delivered.', off: 'Problem is on: this phone is switched off.', swapped: 'Problem is on: the old OTP comes after the new one.', refused: 'Problem is on: the SMS company refuses to send.' };
    $('.alert').textContent = `${alerts[problem] ?? ''}${count(stopped, 'was stopped', 'were stopped')}${problem === 'swapped' && coming ? ' 1 message is waiting. Send again on your page.' : count(coming, 'is on its way', 'are on their way')}`.trim();
    $('.alert').hidden = !$('.alert').textContent;

    const mine = messages.filter((message) => message.to === number && message.app === app);
    const list = $('.list');
    const off = problem === 'off';
    list.className = `list ${off ? 'off' : app}`;
    list.replaceChildren(...(off ? [] : mine.map(bubble)));
    if (off || mine.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = off ? 'This phone is switched off.' : messages.length ? `No ${app === 'sms' ? 'SMS' : 'WhatsApp messages'} for this number yet.` : 'No messages yet. Send an OTP from your website and it will come here.';
      list.append(empty);
    }
    list.scrollTop = list.scrollHeight;
  }

  function bubble(message) {
    const item = document.createElement('div');
    item.className = 'msg';
    const part = (tag, className, text) => {
      const element = document.createElement(tag);
      element.className = className;
      element.textContent = text;
      item.append(element);
      return element;
    };
    part('p', 'from', message.from);
    part('p', 'text', message.text);
    part('p', 'time', clock(message.time));
    // Only an SMS whose real text is known has "parts".
    if (message.parts > 1) part('p', 'hint', `Counts as ${message.parts} SMS${message.because ? `, because of “${message.because}”` : ', because it is long'}`);
    if (message.note) part('p', 'hint bad', message.note);
    if (message.autofill?.wrong) part('p', 'hint bad', 'Phones cannot read the autofill line. The last line must be like: @example.com #123456');
    else if (message.autofill) part('p', 'hint', `The autofill line is right, for ${message.autofill.host}`);
    const { code } = message;
    if (code) {
      const button = part('button', 'use', `Use code ${code}`);
      button.type = 'button';
      button.onclick = async () => {
        button.textContent = (await useCode(code)) ? 'Filled in' : 'Copied';
        setTimeout(() => (button.textContent = `Use code ${code}`), 1500);
      };
    }
    return item;
  }

  // Like a real phone: puts the code in the website's OTP box. If there is no box, it copies the code.
  async function useCode(code) {
    const box = [...document.querySelectorAll('input[autocomplete~="one-time-code"], input[name*="otp" i], input[id*="otp" i]')].find((input) => input.offsetParent);
    if (!box) {
      await navigator.clipboard?.writeText(code).catch(() => {});
      return false;
    }
    const type = (input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      for (const event of ['input', 'change']) input.dispatchEvent(new Event(event, { bubbles: true }));
    };
    const single = box.maxLength === 1 ? [...(box.form ?? document).querySelectorAll('input[maxlength="1"]')] : [];
    if (single.length >= code.length) [...code].forEach((digit, i) => type(single[i], digit));
    else type(box, code);
    box.focus();
    return true;
  }

  // Your choice stays, also after a reload. Some browsers do not allow saving, then it is only for this page.
  const place = document.createElement('div');
  place.append(...root.children);
  root.append(place);
  function moveTo(side) {
    place.className = side;
    const label = `Move phone to the ${side === 'left' ? 'right' : 'left'}`;
    $('.move').setAttribute('aria-label', label);
    $('.move').title = label;
  }
  let side = 'right';
  try { side = localStorage.getItem('mockphone-side') === 'left' ? 'left' : 'right'; } catch { /* not allowed */ }
  moveTo(side);
  $('.move').onclick = () => {
    side = side === 'left' ? 'right' : 'left';
    moveTo(side);
    try { localStorage.setItem('mockphone-side', side); } catch { /* not allowed */ }
  };
  $('.open').onclick = () => show(true);
  $('.close').onclick = () => show(false);
  $('#number').onchange = (event) => { number = event.target.value; draw(); };
  for (const tab of root.querySelectorAll('[role="tab"]')) tab.onclick = () => { app = tab.dataset.app; draw(); };
  $('#problem').onchange = (event) => fetch(`${server}/problem`, { method: 'POST', body: JSON.stringify({ to: number, problem: event.target.value || null }) });
  $('.clear').onclick = () => fetch(`${server}/clear`, { method: 'POST' });

  const arrived = (message) => {
    ({ to: number, app } = message);
    show(true);
  };

  // Browsers allow only about 6 open connections to one website. So only the tab you look at stays connected.
  let events = null;
  let connectedBefore = false;
  function connect() {
    if (document.hidden) {
      events?.close();
      events = null;
      return;
    }
    if (events) return;
    events = new EventSource(`${server}/events`);
    events.onmessage = ({ data }) => {
      const update = JSON.parse(data);
      if (update.numbers) states = update.numbers;
      if (update.about) return arrived(update.about); // it was stopped or comes late, so show why
      if (!update.add && !update.all) return draw();
      if (update.add) {
        messages.push(update.add);
        return arrived(update.add);
      }
      const known = new Set(messages.map((message) => message.id));
      const missed = connectedBefore && update.all.some((message) => !known.has(message.id));
      connectedBefore = true;
      messages = update.all;
      if (missed) arrived(messages.at(-1)); // it came while this tab was hidden
      else draw();
    };
  }
  document.addEventListener('visibilitychange', connect);
  connect();

  if (ownPage) {
    phone.classList.add('page');
    $('.close').hidden = $('.move').hidden = true;
    show(true);
  } else {
    draw();
  }
  document.body.append(host);
})();
