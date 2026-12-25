import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/cli.js', import.meta.url)), ...args], { encoding: 'utf8', timeout: 10_000 });

test('--version and --help answer, and start no phone', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const name of ['--version', '-v']) assert.deepEqual([run(name).status, run(name).stdout.trim()], [0, version]);
  for (const name of ['--help', '-h']) {
    const { status, stdout } = run(name);
    assert.equal(status, 0);
    assert.match(stdout, /npx mockphone npm run dev/);
    assert.doesNotMatch(stdout, /MockPhone is on/);
  }
});

test('without a command it explains what to do', () => {
  const { status, stdout } = run();
  assert.equal(status, 1);
  assert.match(stdout, /npx mockphone npm run dev/);
});
