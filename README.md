# MockPhone

A virtual phone for testing OTPs while you build.

Your website sends an SMS or a WhatsApp message with its normal code. MockPhone catches it and shows it on a phone in the corner of your page. No real message is sent, and you don't need a paid account.

![A login page with the virtual phone in the corner, showing an OTP](docs/phone.png)

> This is an early version. It works with Node.js projects that use Twilio or the WhatsApp Cloud API.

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

## Good to know

- **Any 10-digit number works**, real or not, with or without +91. Every number gets its own phone.
- **A wrong number gets the same error** that Twilio gives, so you can test that too.
- **The phone also has its own page** at `http://localhost:4000`.

## On a live website

MockPhone is only for your own computer.

- When `NODE_ENV` is `production`, it is off and your messages go to real phones.
- The phone is added only to pages opened on `localhost`.
- Other websites cannot read the messages.

Don't use the `mockphone` command on a live server. If `NODE_ENV` is not set to `production` there, your customers won't get their messages.

## What works today

| Service | Works | Not yet |
| --- | --- | --- |
| Twilio | Sending SMS and WhatsApp messages | Twilio Verify, delivery reports, calls |
| WhatsApp Cloud API | Text and template messages | Buttons, pictures, delivery reports |

If your project calls something that isn't copied yet, MockPhone returns an error that says so.

## Try the example

```sh
git clone https://github.com/Helal-Uddin-916/mockphone.git
cd mockphone/example
npm install
npm run dev
```

## Run the tests

```sh
npm test
```

## License

[MIT](LICENSE)
