// Lets the real phone (phone.js) work on this page without a server. Everything stays in this browser tab.
(() => {
  const messages = [];
  const numbers = {}; // the problem that is on for each number
  const screens = new Set();
  const tell = (update) => { for (const screen of screens) screen.onmessage?.({ data: JSON.stringify(update) }); };

  window.EventSource = class {
    constructor() {
      screens.add(this);
      setTimeout(() => this.onmessage?.({ data: JSON.stringify({ all: messages, numbers }) }));
    }
    close() { screens.delete(this); }
  };
  window.fetch = async (address, { body } = {}) => {
    if (address.endsWith('/clear')) {
      messages.length = 0;
      tell({ all: messages, numbers });
    } else if (address.endsWith('/problem')) {
      const { to, problem } = JSON.parse(body);
      numbers[to] = { problem, stopped: 0, coming: numbers[to]?.coming ?? 0 };
      tell({ numbers });
    }
    return new Response(null, { status: 204 });
  };

  function arrive(message) {
    const saved = { id: crypto.getRandomValues(new Uint32Array(2)).join('-'), time: Date.now(), ...message };
    messages.push(saved);
    tell({ add: saved });
  }
  function send(message) {
    const state = (numbers[message.to] ??= { problem: null, stopped: 0, coming: 0 });
    if (!state.problem) return arrive(message);
    if (state.problem === 'late') {
      state.coming += 1;
      setTimeout(() => {
        state.coming -= 1;
        arrive(message);
        tell({ numbers });
      }, 10_000);
    } else state.stopped += 1;
    tell({ numbers, about: { to: message.to, app: message.app } });
  }

  const $ = (id) => document.getElementById(id);
  const show = (step) => {
    for (const id of ['step-number', 'step-otp', 'step-done']) $(id).hidden = id !== step;
    ({ 'step-number': $('mobile'), 'step-otp': $('otp'), 'step-done': $('again') })[step].focus({ preventScroll: true });
  };
  let otp;
  $('step-number').onsubmit = (event) => {
    event.preventDefault();
    const typed = $('mobile').value.replace(/[\s()-]/g, '');
    const to = /^\d{10}$/.test(typed) ? `+91${typed}` : typed;
    const right = /^\+91/.test(to) ? /^\+91\d{10}$/.test(to) : /^\+[1-9]\d{7,14}$/.test(to);
    $('number-error').textContent = right ? '' : 'Enter 10 digits, or a number with + and the country code.';
    if (!right) return;
    otp = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    const app = event.submitter?.value ?? 'sms';
    $('otp').value = $('otp-error').textContent = '';
    show('step-otp');
    send({ app, to, from: app === 'sms' ? '+15005550006' : 'Your business', text: app === 'sms' ? `${otp} is your MyShop OTP.` : `${otp} is your verification code.`, code: otp });
  };
  $('step-otp').onsubmit = (event) => {
    event.preventDefault();
    if ($('otp').value.trim() === otp) show('step-done');
    else $('otp-error').textContent = 'Wrong OTP. Look at the phone and try again.';
  };
  $('change').onclick = $('again').onclick = () => show('step-number');
  $('copy').onclick = async () => {
    await navigator.clipboard?.writeText($('command').textContent).catch(() => {});
    $('copy').textContent = 'Copied';
    setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500);
  };
})();
