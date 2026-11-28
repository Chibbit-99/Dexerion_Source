'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const { writeBrowserRegistration } = require('../../code/src/main/defaultbrowser');
const { expectedRegistration } = require('../e2e/windows-registration-fixture');

const executable = 'C:\\Test Applications\\谷 Ω 50%\\Dexerion.exe';
const expected = expectedRegistration(executable);

test('batched registration imports exactly the existing 16 per-user string values', async () => {
  const calls = [];
  await writeBrowserRegistration(executable, async args => {
    calls.push(args);
    assert.equal(args.length, 2);
    assert.equal(args[0], 'import');
    const bytes = fs.readFileSync(args[1]);
    assert.deepEqual([...bytes.slice(0, 2)], [0xff, 0xfe]);
    const lines = bytes.toString('utf16le').slice(1).split('\r\n');
    assert.equal(lines.shift(), 'Windows Registry Editor Version 5.00');
    let key;
    const values = [];
    for (const line of lines.filter(Boolean)) {
      if (line.startsWith('[')) {
        const match = /^\[HKEY_CURRENT_USER\\(.*)\]$/.exec(line);
        assert.ok(match, 'all headers must write HKCU');
        key = match[1];
      } else {
        const match = /^(@|"[^"]+")=("(?:[^"\\]|\\.)*")$/.exec(line);
        assert.ok(key && match, 'all values must be well-formed strings');
        values.push([key, match[1] === '@' ? '' : JSON.parse(match[1]), JSON.parse(match[2])]);
      }
    }
    assert.equal(values.length, 16);
    assert.deepEqual(values, expected);
    assert.equal(lines.some(line => /UserChoice|HKEY_LOCAL_MACHINE/i.test(line)), false);
  });
  assert.equal(calls.length, 1);
  assert.equal(fs.existsSync(calls[0][1]), false, 'the temporary .reg was removed');
});

test('an import failure retries the same 16 original argument-safe reg add operations', async () => {
  const calls = [];
  await writeBrowserRegistration(executable, async args => {
    calls.push(args);
    if (args[0] === 'import') throw new Error('fixture: import blocked');
  });
  const [importAttempt, ...fallback] = calls;
  assert.equal(importAttempt[0], 'import');
  assert.equal(fs.existsSync(importAttempt[1]), false, 'temporary import removed even on failure');
  assert.deepEqual(fallback, expected.map(([key, name, value]) => [
    'add', 'HKCU\\' + key, ...(name ? ['/v', name] : ['/ve']), '/t', 'REG_SZ', '/d', value, '/f',
  ]));
});

test('unrepresentable data never creates a .reg import, and serial failures still reject', async () => {
  const runs = [];
  await assert.rejects(
    writeBrowserRegistration('x\r\n[not a real Windows filename]', async args => {
      runs.push(args);
      throw new Error('fixture: blocked');
    }), /fixture: blocked/);
  assert.equal(runs.length, 1);
  assert.equal(runs[0][0], 'add');
});
