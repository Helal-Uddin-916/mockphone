# Security

## Report a problem

Please do **not** open an issue. Use [Report a vulnerability](https://github.com/Helal-Uddin-916/mockphone/security/advisories/new) on GitHub, so only the maintainer can read it. Only the newest version gets fixes.

## What MockPhone promises

MockPhone is a tool for your own computer, while you build. These rules have tests:

1. It is off when `NODE_ENV` is `production`.
2. The phone appears only on pages opened on `localhost`.
3. Other websites and other computers cannot read the messages.
4. Delivery reports go only to `localhost` or `127.0.0.1`.
5. A message that it catches is never sent on to the real service. A call to these services that it cannot catch is stopped.

If you find a way to break one of them, please report it.

## What it does not protect

- Services that it does not know, and programs that are not Node.js, are not stopped. Their messages are real. The [README](README.md#what-works-and-what-does-not) has the list.
- Other programs on your computer can read the messages. They are test messages, so do not send real secrets.
- Do not use the `mockphone` command on a live server.
