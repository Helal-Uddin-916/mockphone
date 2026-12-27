# MockPhone

**Test what happens when an OTP is late or never comes, without sending a real SMS.**

An OTP is the code that a website sends to your phone when you log in. A real SMS shows you that your login works on a good day. But what does your customer see when the code comes late, or never?

MockPhone puts a pretend phone in the corner of your page. The code appears there at once, and one click fills it in. You can also choose that it comes late or never.

![Typing a phone number on a login page. A virtual phone slides up with the OTP, one click fills it in, and the login works.](docs/phone.gif)

**[Try the phone in your browser](https://helal-uddin-916.github.io/mockphone/)**, without installing anything.

## Why use it?

- **Test what goes wrong**, like an OTP that comes late or never, an old one that comes after the new one, or an SMS company that refuses to send. That is hard to do with a real SMS.
- **Start before your SMS account is ready.** Test messages are not really sent, so you need no paid account.
- **Use any number.** Invented numbers and other countries work too.
- **No waiting and no typing.** One click fills in the OTP.
- **Your tests and AI coding tools can log in too.** They read the OTP from the phone.
- **Your code for sending stays the same.** MockPhone has no dependencies.

Before you go live, still send one real message as a last check.

It is for Node.js projects that use Twilio, Twilio Verify, MSG91, the WhatsApp Cloud API or OpenWA-OTP. It does not work with login services like Firebase and Supabase, or with email. See [what works, and what does not](#what-works-and-what-does-not).

## Start in 30 seconds

Install it in your project:

```sh
npm install -D mockphone
```

Put `npx mockphone` in front of the command that starts your project:

```sh
npx mockphone npm run dev
```

Open your website on `localhost` and send an OTP. The phone slides up with the message. Click **Use code** to fill in the OTP.

You need Node.js 20.6 or newer.

## Examples

### Next.js

This is a normal route with Twilio, `app/api/send-otp/route.js`. Nothing in it is about MockPhone:

```js
import twilio from 'twilio';

export async function POST(request) {
  const { mobile } = await request.json();
  const client = twilio(process.env.TWILIO_SID, process.env.TWILIO_TOKEN);
  const otp = String(Math.floor(100000 + Math.random() * 900000)); // save it, to check it later
  await client.messages.create({ to: mobile, from: process.env.TWILIO_FROM, body: `Your OTP is ${otp}` });
  return Response.json({ sent: true });
}
```

```sh
npx mockphone npx next dev
```

### Express

```js
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.static('public'));

app.post('/send-otp', async (req, res) => {
  const otp = String(Math.floor(100000 + Math.random() * 900000)); // save it, to check it later
  const answer = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: req.body.mobile, type: 'text', text: { body: `Your OTP is ${otp}` } }),
  });
  res.json({ sent: answer.ok });
});

app.listen(3000);
```

```sh
npx mockphone node server.js
```

The Twilio library needs an account SID that starts with `AC` and any token, also in a test. Invented ones are fine.

### Twilio Verify

Twilio Verify works too. Twilio normally makes and checks the OTP for you, so MockPhone does the same:

```js
const verify = client.verify.v2.services(process.env.TWILIO_VERIFY_SID);

await verify.verifications.create({ to: '+919876543210', channel: 'sms' });

const { status } = await verify.verificationChecks.create({ to: '+919876543210', code });
// status is 'approved' or 'pending'
```

It follows [Twilio's rules](https://www.twilio.com/docs/verify/api): a code works once and for 10 minutes, sending again keeps the same code, and the 6th wrong try is refused.

### MSG91

MSG91 works too, for example its OTP service:

```js
const headers = { authkey: process.env.MSG91_AUTHKEY };
const otpUrl = 'https://control.msg91.com/api/v5/otp';

await fetch(`${otpUrl}?template_id=${templateId}&mobile=919876543210`, { method: 'POST', headers });

const answer = await fetch(`${otpUrl}/verify?otp=${otp}&mobile=919876543210`, { headers });
const { type } = await answer.json(); // 'success' or 'error'
```

It follows [MSG91's rules](https://docs.msg91.com/otp), and they are not the same as Twilio's:

- The OTP has 4 digits and works for 15 minutes, unless you set `otp_length` or `otp_expiry`.
- "Send again" sends the same OTP, at most 2 times.
- A wrong or old OTP still has status 200. Look at `type`, not at the status.

The text of your templates is in your MSG91 account, so the phone shows a simple text with the OTP and your values.

#### Check your MSG91 templates

MSG91 can answer `success` and the SMS still never arrives, because a value does not fit the template. You can find some of these mistakes before you go live. Copy the text of your templates from MSG91 into a file `mockphone.config.mjs`, in the folder where you start your project:

```js
export default {
  msg91: {
    templates: {
      'your-template-id': 'Your MyShop OTP is ##OTP##. Valid for ##minutes## minutes.',
    },
  },
};
```

The phone then shows the real text, and tells you when:

- a value is missing or empty
- a name is written differently, like `Minutes` and `minutes`. For MSG91 [these are two names](https://docs.msg91.com/sms/send-sms)
- a value has [more than 40 characters](https://msg91.com/help/dlt-registration-in-india/error-description-sms-not-matched-with-dlt-template)
- the SMS is so long that it counts as 2 or more

It cannot see your MSG91 account. So it does not know if your template is approved, or if the text in the file is still the same.

### OpenWA-OTP

[OpenWA-OTP](https://github.com/UmangSattawan/OpenWA-OTP) is a separate project by someone else. It sends real OTPs from your own WhatsApp number. With MockPhone you can build and test your login without sending any, so your tests don't put your number at risk.

Your project calls it like always:

```js
const call = (action, data) => fetch(`${process.env.OPENWA_URL}/api/v1/apps/my-app/${action}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.OPENWA_KEY },
  body: JSON.stringify(data),
});

await call('send-otp', { phone: '919876543210' });

const answer = await call('verify-otp', { phone: '919876543210', otp });
const { verified } = await answer.json(); // true or false
```

You run OpenWA-OTP yourself, so MockPhone must know its address. Write the same address in a file `mockphone.config.mjs`, in the folder where you start your project:

```js
export default {
  openwaOtp: { url: 'http://localhost:3001' }, // or 'https://otp.example.com'
};
```

You don't need to start OpenWA-OTP, and any API key works. MockPhone answers [like OpenWA-OTP](https://github.com/UmangSattawan/OpenWA-OTP/blob/main/src/index.js): a code works once and for 5 minutes, the 6th wrong try is refused, and a new code for the same number needs 60 seconds.

If you changed these settings in OpenWA-OTP, or if your automatic tests can't wait, add them next to `url`: `otpLength: 4`, `otpTtlSeconds: 600`, `recipientCooldownSeconds: 0`.

- **Only calls from your Node.js code are caught.** A call from the browser goes to the real OpenWA-OTP. Your API key must not be in the browser anyway.
- MockPhone catches every call to this address. Use the address of OpenWA-OTP only, not the one of your own website.
- The phone shows a simple text, because your real text is in your OpenWA-OTP dashboard.

## Test a problem

![The phone with an SMS. Under the phone number is the menu to test a problem.](docs/phone.png)

In real life an OTP can come late, or never. Choose a problem in the **Test a problem** menu on the phone. It works for one phone number, so send one OTP first to see the number there.

| Choice | What happens on the phone |
| --- | --- |
| Normal | The message arrives at once |
| OTP comes late | The message arrives after 10 seconds |
| OTP is not delivered | The message never arrives |
| Phone is switched off | The screen is dark, and messages never arrive, also not later |
| Old OTP comes last | The first message waits until you send again. Then the new one arrives, and the old one 3 seconds later |
| Too many requests | The SMS company refuses to send, so nothing arrives |

Your code gets the same answer as always, because the real service does not know about the problem yet either. Only with "Too many requests" it gets an error.

### An old OTP after the new one

A customer waits for a slow SMS and clicks "Send again". The new OTP comes first, and then the old one. They type the one that came last, and it is wrong. What does your page say?

Choose **Old OTP comes last**, send an OTP, and click "Send again" on your page. This also works if your page locks that button for a minute. Twilio Verify, and sending again with MSG91, keep the same OTP, so there both messages have the same number.

### Too many requests

Your code gets the error of the real service:

| Service | Error |
| --- | --- |
| Twilio messages | Status 429, code [20429](https://www.twilio.com/docs/api/errors/20429) |
| Twilio Verify | Status 429, code [60203](https://www.twilio.com/docs/api/errors/60203) |
| WhatsApp Cloud API | Code [131056](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes). WhatsApp does not document the status, so MockPhone uses 400 |
| MSG91, sending again | Status 200 with `"type": "error"` and `OTP retry count maxed out` |
| OpenWA-OTP | Status 429 with `retryAfter` |

It does nothing for the first OTP and Flow of MSG91, because MSG91 does not document such an error, and for your own SMS company. There the message arrives, and the terminal says it.

### Delivery reports

If your Twilio code passes a `statusCallback`, MockPhone sends the reports that Twilio would send, [signed like Twilio does](https://www.twilio.com/docs/usage/security):

| Choice | Reports for SMS | Reports for WhatsApp through Twilio |
| --- | --- | --- |
| Normal, or late | `sent`, `delivered` | `sent`, `delivered` |
| Not delivered | `sent`, `undelivered` with error 30008 | `sent`, `undelivered` with error 63024 |
| Switched off | `sent`, `undelivered` with error 30003 | `sent` |

With a Messaging Service, there is a `queued` report first.

- **Reports go only to `localhost` or `127.0.0.1`.** For any other address MockPhone sends nothing and says so in the terminal, so a test never touches a real website.
- The signature uses the auth token in your code. If your code uses an API key instead, start MockPhone with `TWILIO_AUTH_TOKEN` set.

## Automatic tests

Automatic tests, for example with Playwright, can read the OTP too. AI coding tools can do the same.

```js
import { expect, test } from '@playwright/test';
import { waitForOtp } from 'mockphone/test';

test('log in', async ({ page }) => {
  await page.goto('http://localhost:3000');
  await page.getByLabel('Mobile number').fill('98765 43210');

  const start = Date.now(); // before the click
  await page.getByRole('button', { name: 'Send OTP by SMS' }).click();
  const otp = await waitForOtp('+919876543210', { after: start });

  await page.getByLabel('6-digit OTP').fill(otp);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('You are logged in')).toBeVisible();
});
```

Start your project with MockPhone first, or let Playwright do it with [`webServer`](https://playwright.dev/docs/test-webserver): `command: 'npx mockphone npm run dev'`.

**Save the time before the click.** An OTP can arrive faster than your next line of code. With `after`, your test finds it, and never picks up an older one. Without `after`, `waitForOtp` only returns an OTP that comes after the call.

| Option | What it does | Normal value |
| --- | --- | --- |
| `after` | Only OTPs that came after this time | The moment of the call |
| `app` | Only `'sms'` or only `'whatsapp'` | Both |
| `timeout` | How long to wait, in milliseconds | `10000` |
| `port` | The port of MockPhone | `MOCKPHONE_PORT`, or `4000` |

If no OTP comes, the error tells you what to check.

If several tests run at the same time, give each one its own phone number.

Other tools can read the messages as JSON, newest first. You can leave out `to` and `app`:

```sh
curl "http://localhost:4000/messages?to=+919876543210&app=sms"
```

### AI coding tools

AI tools like Claude Code and Cursor can open your page in a browser, but they stop at the OTP, because they have no phone. MockPhone can give them one. It uses [MCP](https://modelcontextprotocol.io), the common way to connect tools to an AI.

In Claude Code, run this in your project:

```sh
claude mcp add mockphone -- npx mockphone mcp
```

For other tools, add this to their MCP settings:

```json
{ "mcpServers": { "mockphone": { "command": "npx", "args": ["mockphone", "mcp"] } } }
```

Start your project with `npx mockphone` as always, and ask the AI, for example: "Test the login with +919876543210. Also check what happens when the OTP never arrives."

| Tool | What the AI can do |
| --- | --- |
| `get_otp` | Get the newest OTP of a phone number, or wait for it |
| `read_messages` | Read the last 20 messages |
| `test_problem` | Turn on any choice of "Test a problem" |

The AI needs its own browser tool to click on your page. It sees only the messages on the virtual phone. If MockPhone does not use port 4000, set `MOCKPHONE_PORT` for the MCP server too.

### Messages without an OTP

`waitForMessage` waits for any message, like "Your order is on its way", and returns all of it:

```js
import { waitForMessage } from 'mockphone/test';

const message = await waitForMessage('+919876543210', { after: start });
expect(message.text).toContain('on its way'); // also: from, app, code, time
```

It has the same options as `waitForOtp`.

## Your own SMS company

You use a company that MockPhone does not know? Describe it in a file `mockphone.config.mjs`, in the folder where you start your project:

```js
export default {
  services: [
    {
      host: 'api.my-sms-company.example', // calls to this address go to the phone
      handle({ method, path, query, headers, body }, deliver) {
        if (path !== '/send') return; // not copied: your project gets an error with status 501
        deliver({ to: body.mobile, text: body.message, from: 'MYSHOP' });
        return { status: 200, body: { success: true } }; // the answer that your project gets
      },
    },
  ],
};
```

Look in the documentation of your company for the path, the names of the fields and the right answer. MockPhone cannot check if they are right.

- `body` is already an object if your project sends JSON or a form.
- `deliver` puts the message on the phone. It also takes `app: 'whatsapp'`, and `code` if MockPhone finds the wrong OTP.
- "Test a problem" and `waitForOtp` work with your company too.
- Start MockPhone again after you change the file.

## Check your SMS

The phone tells you two things that you normally see only later:

- **Is it more than one SMS?** A normal SMS has 160 characters. One special character, like `₹` or an emoji, makes it [only 70](https://www.twilio.com/docs/glossary/what-sms-character-limit). A longer text counts as 2 or more SMS, and costs more. The phone shows how many, and which character is the reason.
- **Can a phone fill in the OTP safely?** Then the last line of the SMS must be like `@example.com #123456`, with [these rules](https://wicg.github.io/sms-one-time-codes/). The phone says if the line is wrong.

It checks only an SMS whose real text it knows: Twilio messages, MSG91 templates from your config file, and your own SMS company. The autofill line is checked in every SMS.

## Good to know

- **The phone covers something?** Click the arrows at the top of the phone to move it to the other side.

- **Any 10-digit number works**, real or not, with or without +91. It is always an Indian number.
- **How it finds the OTP:** it looks next to words like "OTP" or "code" first, and then takes the longest number with 4 to 8 digits. Prices like `Rs 2500` are skipped, and `507-240` becomes `507240`.
- **Other countries work too.** Write the `+` and the country code, like `+15558675310`, with 8 to 15 digits in total. WhatsApp numbers also work without the `+`, but then the terminal reminds you to add it.
- **Every number gets its own phone.**
- **A wrong number gets the same error** that Twilio gives, so you can test that too.
- **Keep the + and the country code in your code.** MockPhone also accepts Indian numbers without them, but the real Twilio needs them, and the real WhatsApp can [send to a wrong number](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers). The terminal reminds you.
- **The phone also has its own page** at `http://localhost:4000`. If that port is busy, the terminal shows another one. To choose the port yourself, set `MOCKPHONE_PORT`:

  ```sh
  MOCKPHONE_PORT=4500 npx mockphone npm run dev
  ```

  In PowerShell on Windows, run `$env:MOCKPHONE_PORT=4500` first, and then the normal command.
- **Only the tab you look at is connected.** When you go back to another tab, it shows the messages it missed.

## On a live website

MockPhone is only for your own computer.

- When `NODE_ENV` is `production`, it is off and your messages go to real phones.
- The phone is added only to pages opened on `localhost`.
- Other websites cannot read the messages. Other computers on your network cannot read them either.

Don't use the `mockphone` command on a live server. If `NODE_ENV` is not set to `production` there, your customers won't get their messages.

## What works, and what does not

| Service | Works | Not yet |
| --- | --- | --- |
| Twilio | Sending SMS and WhatsApp messages, delivery reports | `read` reports, reading or changing a sent message, calls |
| Twilio Verify | Sending and checking OTPs by SMS and WhatsApp | OTPs by call and email |
| MSG91 | OTP: send, check and send again by SMS. Flow SMS | OTPs by voice call, SMS for a later time, the OTP widget, WhatsApp, email |
| OpenWA-OTP | Sending and checking OTPs | Its dashboard, its limit of requests in 15 minutes |
| WhatsApp Cloud API | Text and template messages | Buttons, pictures, delivery reports |

If your project calls something that isn't copied yet, MockPhone returns an error that says so.

**What does not work:**

- **Email OTPs and phone calls.** MockPhone does not see them, so they are really sent.
- **Other SMS companies**, until you [describe them](#your-own-sms-company). Without that, their messages are really sent.
- **Login services that send the OTP for you**, like Supabase, Firebase, Clerk and Auth0. The message usually leaves from their servers and not from your code, so MockPhone does not see it and it is really sent.
- **Projects that are not Node.js**, like Python, PHP or Bun, and code that runs in an Edge runtime.
- **Some ways of calling.** `fetch`, `node:https` and libraries that use them are caught, like `twilio` and `axios`. MockPhone cannot show messages sent with HTTP/2, the `undici` package or a Twilio region. It stops these calls with an error, so they are not really sent. Calls through a company proxy are not fully tested.
- **Checking if a number exists.** Only the length and the start of a number are checked.
- **Real delivery.** It cannot tell you if a phone company would block your message, or if your account is set up right. Send one real message before you go live.
- **The text of your templates**, because it is saved in your Twilio, MSG91 or WhatsApp account. For MSG91 you can [add it yourself](#check-your-msg91-templates).

### Tested projects

Every change is tested in a real browser with these projects:

- Next.js 16 (App Router, `next dev`)
- Vite 8 with React, and the API in a separate Express server
- Express 5 with helmet
- NestJS 12
- Hono 5

### Pages with very strict security rules

Some pages allow only scripts with a secret word, called a `nonce`. The phone cannot appear on those pages. Your messages are still caught: the terminal tells you, and you can read them on the phone's own page. If the rule is written in a `<meta>` tag instead of a header, the phone is missing too, but the terminal does not tell you.

## Try the example

```sh
git clone https://github.com/Helal-Uddin-916/mockphone.git
cd mockphone
npm run dev
```

This starts a small shop website. Open the address it shows, usually http://localhost:3000.

## Help

- Something does not work, or you miss a service: [open an issue](https://github.com/Helal-Uddin-916/mockphone/issues/new/choose).
- You want to change something: [CONTRIBUTING.md](CONTRIBUTING.md).
- You found a security problem: [SECURITY.md](SECURITY.md).

MockPhone is not made by or connected to Twilio, MSG91, OpenWA-OTP, Meta or WhatsApp.

## License

[MIT](LICENSE)
