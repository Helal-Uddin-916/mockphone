// MyShop: a small website to test with. This is the normal code for paid SMS and WhatsApp.
// Notice that MockPhone is not mentioned anywhere in this file.
import { randomInt } from 'node:crypto';
import net from 'node:net';
import express from 'express';
import twilio from 'twilio';

const sms = twilio(process.env.TWILIO_SID ?? `AC${'0'.repeat(32)}`, process.env.TWILIO_TOKEN ?? 'no-key-yet');
const whatsappId = process.env.WHATSAPP_PHONE_ID ?? '100000000000000';
const whatsappToken = process.env.WHATSAPP_TOKEN ?? 'no-key-yet';

async function sendSms(mobile, otp) {
  await sms.messages.create({ to: mobile, from: process.env.TWILIO_FROM ?? '+15005550006', body: `${otp} is your MyShop OTP. Do not share it with anyone.` });
}

// Twilio Verify makes the OTP and checks it, so this file never sees the OTP.
const verify = sms.verify.v2.services(process.env.TWILIO_VERIFY_SID ?? `VA${'0'.repeat(32)}`);

async function sendWhatsApp(mobile, otp) {
  const response = await fetch(`https://graph.facebook.com/v21.0/${whatsappId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${whatsappToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: mobile, type: 'template',
      template: { name: 'login_otp', language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: otp }] }] },
    }),
  });
  if (!response.ok) throw Object.assign(new Error('WhatsApp message failed'), { code: (await response.json()).error?.code });
}

const app = express();
app.use(express.json());
app.use(express.static(new URL('./public', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replaceAll('%20', ' ')));

const waiting = new Map(); // mobile number -> its OTP
/** 10 digits is an Indian number. Every other country needs the + and the country code. */
const clean = (mobile) => String(mobile ?? '').replace(/[\s()-]/g, '').replace(/^\d{10}$/, '+91$&');

app.post('/send-otp', async (req, res) => {
  const mobile = clean(req.body.mobile);
  const useVerify = req.body.app === 'verify';
  const otp = String(randomInt(100000, 1000000));
  try {
    if (useVerify) await verify.verifications.create({ to: mobile, channel: 'sms' });
    else await (req.body.app === 'whatsapp' ? sendWhatsApp : sendSms)(mobile, otp);
  } catch (error) {
    if ([60202, 60203].includes(error.code)) return res.status(429).json({ message: 'Too many tries. Wait 10 minutes.' });
    const wrongNumber = [21211, 21604, 60200, 131009].includes(error.code);
    return res.status(wrongNumber ? 400 : 502).json({ message: wrongNumber ? 'Enter 10 digits, or a number with + and the country code.' : 'The OTP could not be sent. Try again.' });
  }
  waiting.set(mobile, { otp, useVerify, until: Date.now() + 5 * 60_000, tries: 0 });
  res.json({ mobile });
});

/** Asks Twilio Verify if the OTP is right. Returns a message if it is not. */
async function checkWithVerify(mobile, otp) {
  try {
    const { status } = await verify.verificationChecks.create({ to: mobile, code: otp });
    return status === 'approved' ? null : 'Wrong OTP. Check the phone and try again.';
  } catch (error) {
    if (error.code === 60202) return 'Too many tries. Wait 10 minutes.';
    return 'This OTP is no longer valid. Send a new one.';
  }
}

app.post('/login', async (req, res) => {
  const mobile = clean(req.body.mobile);
  if (waiting.get(mobile)?.useVerify) {
    const problem = await checkWithVerify(mobile, String(req.body.otp).trim());
    if (problem) return res.status(400).json({ message: problem });
    waiting.delete(mobile);
    return res.json({ mobile });
  }
  const sent = waiting.get(mobile);
  if (!sent || sent.until < Date.now() || sent.tries >= 5) return res.status(400).json({ message: 'This OTP is no longer valid. Send a new one.' });
  sent.tries += 1;
  if (String(req.body.otp).trim() !== sent.otp) return res.status(400).json({ message: 'Wrong OTP. Check the phone and try again.' });
  waiting.delete(mobile);
  res.json({ mobile });
});

// If another project already uses this port, take the next one.
const inUse = (port) => new Promise((resolve) => {
  const socket = net.connect(port, 'localhost');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
let port = Number(process.env.PORT) || 3000;
while (await inUse(port)) port += 1;
app.listen(port, () => console.log(`  MyShop is ready. Open this in your browser: http://localhost:${port}\n`));
