import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('the website shows the same phone as MockPhone', async () => {
  assert.equal(await read('../site/phone.js'), await read('../src/phone-screen.js'), 'Run: npm run site');
});
