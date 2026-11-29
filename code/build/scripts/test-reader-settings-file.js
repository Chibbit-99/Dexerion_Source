'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MAX_BYTES, encodeReaderSettings, decodeReaderSettings, readReaderSettings, writeReaderSettings } =
  require('../../code/src/main/reader-settings-file');

const desired = { theme: 'dark', size: 'large', spacing: 'relaxed', width: 'narrow' };
const kind = 'dexerion-reader-appearance';
const decode = (reader, extra = {}) => decodeReaderSettings(Buffer.from(JSON.stringify({ kind, version: 1, reader, ...extra })));

test('Reader backup round-trips only the versioned reading presentation', () => {
  const saved = encodeReaderSettings({ ...desired, apiKey: 'secret', path: '/user/settings', urls: ['https://example.com'] });
  assert.deepEqual(JSON.parse(saved), { kind, version: 1, reader: desired });
  assert.deepEqual(decodeReaderSettings(Buffer.from(saved)), desired);
  assert.deepEqual(decodeReaderSettings(Buffer.from('\uFEFF' + saved)), desired);
  assert.deepEqual(decode({ width: 'wide' }), { width: 'wide' });
  assert.deepEqual(JSON.parse(encodeReaderSettings({})).reader, { theme: 'system', size: 'medium', spacing: 'normal', width: 'medium' });
});

test('Invalid metadata, unknown fields and invalid values reject the entire backup', () => {
  for (const input of [
    null, true, 'system', [], {}, { size: 'huge' }, { size: 15 }, { theme: 'auto' },
    { width: ['wide'] }, { spacing: null }, { theme: 'light', apiKey: 'do not save' },
    { theme: 'light', downloadDir: 'C:\\Users\\Someone' },
    JSON.parse('{"__proto__":{"polluted":true},"theme":"light"}'),
    JSON.parse('{"constructor":null,"theme":"light"}'),
  ]) assert.equal(decode(input), null);
  for (const patch of [{ kind: 'another-app' }, { version: '1' }, { version: 2 }, { profileId: 'default' }]) {
    assert.equal(decode(desired, patch), null);
  }
  for (const bytes of [
    Buffer.alloc(0), Buffer.from('{'), Buffer.from([0xc3, 0x11]), Buffer.alloc(MAX_BYTES + 1, 32),
    Buffer.from(encodeReaderSettings(desired) + 'true'), 'not bytes',
  ]) assert.equal(decodeReaderSettings(bytes), null);
  assert.equal({}.polluted, undefined);
});

test('File helpers reject oversized and nonregular inputs and protect profile exports', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-reader-file-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const file = path.join(dir, 'selected.json');
  await writeReaderSettings(file, desired);
  assert.deepEqual(await readReaderSettings(file), desired);
  await writeReaderSettings(file, { ...desired, width: 'wide' });
  assert.deepEqual(await readReaderSettings(file), { ...desired, width: 'wide' });
  fs.writeFileSync(file, encodeReaderSettings(desired).padEnd(MAX_BYTES + 1, ' '));
  assert.equal(await readReaderSettings(file), null);
  assert.equal(await readReaderSettings(dir), null);
  await assert.rejects(writeReaderSettings(dir, desired));
  assert.deepEqual(fs.readdirSync(dir), ['selected.json']);
  await assert.rejects(writeReaderSettings(file, desired, dir), /profile data/);
  const protectedRoot = path.join(dir, 'profile'), accounts = path.join(protectedRoot, 'Accounts');
  fs.mkdirSync(accounts, { recursive: true });
  await assert.rejects(writeReaderSettings(path.join(accounts, 'account.json'), desired, protectedRoot), /profile data/);
  await writeReaderSettings(file, desired, protectedRoot);
  assert.deepEqual(await readReaderSettings(file), desired);
  if (process.platform !== 'win32') {
    const link = path.join(dir, 'link.json');
    fs.symlinkSync(file, link);
    assert.equal(await readReaderSettings(link), null);
    await writeReaderSettings(link, { ...desired, width: 'wide' }, protectedRoot);
    assert.deepEqual(await readReaderSettings(link), { ...desired, width: 'wide' });
    assert.deepEqual(await readReaderSettings(file), desired);
  }
});
