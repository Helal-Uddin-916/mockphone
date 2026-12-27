// Lets the real phone (phone.js) work on this page without a server. Everything stays in this browser tab.
(() => {
  const messages = [];
  const numbers = {}; // the problem that is on for each number
  const screens = new Set();
  const held = {}; // for "old OTP comes last": the message that waits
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
      if (problem !== 'swapped' && held[to]) release(to, 0);
      tell({ numbers });
    }
    return new Response(null, { status: 204 });
  };

  function arrive(message) {
    const saved = { id: crypto.getRandomValues(new Uint32Array(2)).join('-'), time: Date.now(), ...message };
    messages.push(saved);
    tell({ add: saved });
  }
  function comeLater(message, time) {
    setTimeout(() => {
      numbers[message.to].coming -= 1;
      arrive(message);
      tell({ numbers });
    }, time);
  }
  function release(to, time) {
    comeLater(held[to], time);
    delete held[to];
  }
  /** Returns false if the "SMS company" refuses. */
  function send(message) {
    const state = (numbers[message.to] ??= { problem: null, stopped: 0, coming: 0 });
    if (!state.problem) {
      arrive(message);
      return true;
    }
    if (held[message.to]) {
      arrive(message);
      release(message.to, 3000);
      return true;
    }
    if (state.problem === 'late') {
      state.coming += 1;
      comeLater(message, 10_000);
    } else if (state.problem === 'swapped') {
      state.coming += 1;
      held[message.to] = message;
    } else state.stopped += 1;
    tell({ numbers, about: { to: message.to, app: message.app } });
    return state.problem !== 'refused';
  }

  const $ = (id) => document.getElementById(id);
  const show = (step) => {
    for (const id of ['step-number', 'step-otp', 'step-done']) $(id).hidden = id !== step;
    ({ 'step-number': $('mobile'), 'step-otp': $('otp'), 'step-done': $('again') })[step].focus({ preventScroll: true });
  };
  let otp;
  let last; // where the last OTP was sent: { to, app }
  let resent = false;
  function sendOtp() {
    const { to, app } = last;
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    const sent = send({ app, to, from: app === 'sms' ? '+15005550006' : 'Your business', text: app === 'sms' ? `${code} is your MyShop OTP.` : `${code} is your verification code.`, code });
    if (sent) otp = code;
    return sent;
  }
  const REFUSED = 'We cannot send an OTP right now. Please try again in a few minutes.';
  $('step-number').onsubmit = (event) => {
    event.preventDefault();
    const typed = $('mobile').value.replace(/[\s()-]/g, '');
    const to = /^\d{10}$/.test(typed) ? `+91${typed}` : typed;
    const right = /^\+91/.test(to) ? /^\+91\d{10}$/.test(to) : /^\+[1-9]\d{7,14}$/.test(to);
    $('number-error').textContent = right ? '' : 'Enter 10 digits, or a number with + and the country code.';
    if (!right) return;
    last = { to, app: event.submitter?.value ?? 'sms' };
    resent = false;
    if (!sendOtp()) {
      $('number-error').textContent = REFUSED;
      return;
    }
    $('otp').value = $('otp-error').textContent = '';
    show('step-otp');
  };
  $('resend').onclick = () => {
    resent = sendOtp() || resent;
    $('otp').value = '';
    $('otp-error').textContent = numbers[last.to].problem === 'refused' ? REFUSED : '';
  };
  $('step-otp').onsubmit = (event) => {
    event.preventDefault();
    if ($('otp').value.trim() === otp) show('step-done');
    else $('otp-error').textContent = resent ? 'Wrong OTP. You asked for more than one, so try the other one.' : 'Wrong OTP. Look at the phone and try again.';
  };
  $('change').onclick = $('again').onclick = () => show('step-number');
  $('copy').onclick = async () => {
    await navigator.clipboard?.writeText($('command').textContent).catch(() => {});
    $('copy').textContent = 'Copied';
    setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500);
  };
})();
