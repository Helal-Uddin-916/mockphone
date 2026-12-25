# Help with MockPhone

Thank you for helping. Small changes are welcome at once. For a big change, please open an issue first.

## Start

You need Node.js 20.11 or newer for the tests. There is nothing to install for MockPhone itself.

```sh
git clone https://github.com/Helal-Uddin-916/mockphone.git
cd mockphone
npm test
npm run dev # the example shop
```

`npm run test:projects` makes real projects and opens them in Chrome. It needs the internet and takes a few minutes. Add a name to run only one, like `npm run test:projects -- next`.

## Rules

- **No packages in `src/`.** MockPhone has no dependencies. The example and the test projects may have some.
- **Never call a real service**, not even in a test.
- **Do not guess how a service answers.** Read its official documentation and put the link in a comment. What is not copied yet answers with status 501 and a clear message.
- **Keep the safety rules** in [SECURITY.md](SECURITY.md). They have tests, and those must stay.
- **Never use real phone numbers, keys or customer data**, also not in pictures.
- Add a test for every change.

## Where things are

| File | What it does |
| --- | --- |
| `src/cli.js` | The `mockphone` command |
| `src/register.js` | Runs inside your project: catches the messages and adds the phone to pages |
| `src/phone-server.js` | Keeps the messages and gives them to the phone |
| `src/phone-screen.js` | The phone in the browser |
| `src/services/` | One file for each service |
| `src/config.js` | Reads `mockphone.config.mjs` |
| `src/text.js` | Checks the length and the autofill line of an SMS |
| `src/test.cjs` | `waitForOtp` for automatic tests |
| `site/` | The website. `site/phone.js` is a copy of `src/phone-screen.js`: run `npm run site` after a change |
