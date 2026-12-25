# MockPhone

A virtual phone for testing OTPs while you build.

Your website sends an SMS or a WhatsApp message with its normal code. MockPhone catches it and shows it on a phone in the corner of your page. No real message is sent, and you don't need a paid account.

![A login page with the virtual phone in the corner, showing an OTP](docs/phone.png)

> This is an early version. It works with Node.js projects that use Twilio, MSG91 or the WhatsApp Cloud API.

## Install

MockPhone is not on npm yet. Install it from GitHub:

```sh
npm install -D github:Helal-Uddin-916/mockphone
```

## Use

Put `mockphone` in front of the command that starts your project:

```sh
npx mockphone npm run dev
```

Open your website on `localhost` and send an OTP. The phone slides up with the message. Click **Use code** to fill in the OTP.

You don't change your code. For example, this normal Twilio code works as it is:

```js
await client.messages.create({
  to: '+919876543210',
  from: '+15005550006',
  body: `Your OTP is ${otp}`,
});
```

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

The text of your templates is in your MSG91 account, so the phone cannot show it. It shows a simple text with the OTP and your values.

## Test a problem

In real life an OTP can come late, or never. Choose a problem in the **Test a problem** menu on the phone. It works for one phone number, so send one OTP first to see the number there.

| Choice | What happens on the phone |
| --- | --- |
| Normal | The message arrives at once |
| OTP comes late | The message arrives after 10 seconds |
| OTP is not delivered | The message never arrives |
| Phone is switched off | The screen is dark, and messages never arrive, also not later |

Your code gets the same answer as always, because the real service does not know about the problem yet either.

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

## Good to know

- **Any 10-digit number works**, real or not, with or without +91. It is always an Indian number.
- **Other countries work too.** Write the `+` and the country code, like `+15558675310`, with 8 to 15 digits in total. WhatsApp numbers also work without the `+`, but then the terminal reminds you to add it.
- **Every number gets its own phone.**
- **A wrong number gets the same error** that Twilio gives, so you can test that too.
- **Keep the + and the country code in your code.** MockPhone also accepts Indian numbers without them, but the real Twilio needs them, and the real WhatsApp can [send to a wrong number](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers). The terminal reminds you.
- **The phone also has its own page** at `http://localhost:4000`. If that port is busy, the terminal shows another one.
- **Only the tab you look at is connected.** When you go back to another tab, it shows the messages it missed.

## On a live website

MockPhone is only for your own computer.

- When `NODE_ENV` is `production`, it is off and your messages go to real phones.
- The phone is added only to pages opened on `localhost`.
- Other websites cannot read the messages. Other computers on your network cannot read them either.

Don't use the `mockphone` command on a live server. If `NODE_ENV` is not set to `production` there, your customers won't get their messages.

## What works today

| Service | Works | Not yet |
| --- | --- | --- |
| Twilio | Sending SMS and WhatsApp messages, delivery reports | `read` reports, reading or changing a sent message, calls |
| Twilio Verify | Sending and checking OTPs by SMS and WhatsApp | OTPs by call and email |
| MSG91 | OTP: send, check and send again by SMS. Flow SMS | OTPs by voice call, SMS for a later time, the OTP widget, WhatsApp, email |
| WhatsApp Cloud API | Text and template messages | Buttons, pictures, delivery reports |

If your project calls something that isn't copied yet, MockPhone returns an error that says so.

### Tested projects

The phone is tested in a real browser with these projects:

- Next.js 16 (App Router, `next dev`)
- Vite 8 with React, and the API in a separate Express server
- Express 5 with helmet
- NestJS 12

### Pages with very strict security rules

Some pages allow only scripts with a secret word, called a `nonce`. The phone cannot appear on those pages. Your messages are still caught: the terminal tells you, and you can read them on the phone's own page. If the rule is written in a `<meta>` tag instead of a header, the phone is missing too, but the terminal does not tell you.

## Try the example

```sh
git clone https://github.com/Helal-Uddin-916/mockphone.git
cd mockphone
npm run dev
```

This starts a small shop website. Open the address it shows, usually http://localhost:3000.

## Run the tests

```sh
npm test
```

There is also a slow test. It makes the small projects from the list above in a temporary folder, starts them and the example shop, and logs in with a real browser. It needs the internet and Google Chrome:

```sh
npm run test:projects
```

## License

[MIT](LICENSE)
