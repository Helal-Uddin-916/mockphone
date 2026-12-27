// Delivery reports: Twilio calls the StatusCallback address of your code each time the status of a message changes.
// What is in a report: https://www.twilio.com/docs/messaging/guides/track-outbound-message-status
// When it is sent: https://www.twilio.com/docs/messaging/guides/outbound-message-status-in-status-callbacks
import { createHmac } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

// Why a message was not delivered. A phone that is switched off has no error on WhatsApp: the message stays "sent".
const ERRORS = {
  sms: {
    lost: '30008', // https://www.twilio.com/docs/api/errors/30008 (Unknown error)
    off: '30003', // https://www.twilio.com/docs/api/errors/30003 (Unreachable destination handset)
  },
  whatsapp: { lost: '63024' }, // https://www.twilio.com/docs/api/errors/63024 (Invalid message recipient)
};
const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time).unref(); });
const told = new Set();
const sayOnce = (line) => {
  if (!told.has(line)) console.log(`  MockPhone: ${line}`);
  told.add(line);
};

/** A test must never touch a real website, so reports go only to this computer. */
export function isOnThisComputer(address) {
  return isAddress(address) && ['localhost', '127.0.0.1'].includes(new URL(address).hostname);
}

/**
 * The signature proves that a report comes from Twilio: the address, then every field sorted by name, locked with
 * the auth token. https://www.twilio.com/docs/usage/security
 */
export function sign(token, address, fields) {
  const text = address + Object.keys(fields).sort().map((name) => name + fields[name]).join('');
  return createHmac('sha1', token).update(text, 'utf8').digest('base64');
}

/** Twilio refuses an address that is not complete: https://www.twilio.com/docs/api/errors/21609 */
export function isAddress(address) {
  const url = URL.canParse(address) ? new URL(address) : null;
  return Boolean(url) && ['http:', 'https:'].includes(url.protocol) && !url.hostname.includes('_') && address.length <= 4000;
}

/** Sends "sent", and then "delivered" or "undelivered". "outcome" is what the phone did with the message. */
export async function sendReports({ address, authorization = '', app, viaService, fields, outcome: { problem, wait = 0, arrived } }) {
  if (!isOnThisComputer(address)) {
    sayOnce(`no delivery report was sent to ${address}, because it is not on this computer. Use an address with localhost while you test`);
    return;
  }
  sayOnce('delivery reports to localhost work here, but the real Twilio needs a public address');
  const [user, password = ''] = Buffer.from(authorization.replace(/^Basic /i, ''), 'base64').toString().split(/:(.*)/s);
  // An API key (SK...) has its own secret, but Twilio always signs with the auth token of the account.
  const token = user.startsWith('SK') ? process.env.TWILIO_AUTH_TOKEN : password;
  if (!token) sayOnce('your code uses a Twilio API key, so the delivery reports have no right signature. Start MockPhone with TWILIO_AUTH_TOKEN set to fix this');

  const report = async (status, more) => {
    const all = { ...fields, MessageStatus: status, SmsStatus: status, ...more };
    try {
      const answer = await post(address, all, sign(token ?? '', address, all));
      if (answer >= 400) console.log(`  MockPhone: your project answered ${answer} to the delivery report "${status}"`);
    } catch (error) {
      console.log(`  MockPhone: the delivery report "${status}" did not reach ${address} (${error.code ?? error.message})`);
    }
  };
  const start = Date.now();
  await pause(200);
  if (viaService) await report('queued');
  await report('sent');
  await Promise.all([pause(Math.max(300, wait - (Date.now() - start))), arrived]);
  const stopped = problem === 'lost' || problem === 'off';
  const error = stopped && ERRORS[app][problem];
  if (stopped && !error) return;
  // Only SMS reports have the time of delivery, like 2612251736.
  const time = app === 'sms' && { RawDlrDoneDate: new Date().toISOString().replace(/\D/g, '').slice(2, 12) };
  await report(error ? 'undelivered' : 'delivered', { ...time, ...(error && { ErrorCode: error }) });
}

/** It never follows a redirect, because that could lead to a real website. */
function post(address, fields, signature) {
  const body = new URLSearchParams(fields).toString();
  const url = new URL(address);
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'Content-Length': Buffer.byteLength(body), 'X-Twilio-Signature': signature, 'User-Agent': 'TwilioProxy/1.1' };
  // A website on https://localhost has a certificate that only this computer knows.
  const options = { method: 'POST', headers, timeout: 15_000, agent: false, ...(url.protocol === 'https:' && { rejectUnauthorized: false }) };
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(url, options, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on('timeout', () => request.destroy(new Error('no answer in 15 seconds')));
    request.on('error', reject);
    request.end(body);
  });
}
