'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const { credentialOrigin, createCredentialVault, matchingLoginChoices } = require('../../code/src/main/credential-vault');

function backend(name = 'gnome_libsecret') {
  const key = randomBytes(32);
  return {
    isEncryptionAvailable() { return true; },
    getSelectedStorageBackend() { return name; },
    encryptString(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
    },
    decryptString(value) {
      const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12));
      cipher.setAuthTag(value.subarray(12, 28));
      return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString('utf8');
    },
  };
}
const scope = { profileId: 'profile-A', origin: 'https://example.test:8443', username: 'person' };
const password = ' Secret with spaces 🐇 ';

test('credential choice listing uses only exact-origin eligible metadata and excludes duplicates', () => {
  const protectedRecord = (username, origin = scope.origin) => ({ username, origin, secret: { format: 'dex-os-credential-v1' } });
  const alice = protectedRecord('alice');
  const bob = protectedRecord('bob');
  assert.deepEqual(matchingLoginChoices([alice], scope.origin), []);
  assert.deepEqual(matchingLoginChoices([alice, bob, protectedRecord('other', 'https://example.test')], scope.origin), [alice, bob]);
  assert.deepEqual(matchingLoginChoices([alice, bob, { ...alice }], scope.origin), []);
  assert.deepEqual(matchingLoginChoices([alice, { ...bob, secret: { format: 'legacy' } }], scope.origin), []);
  assert.deepEqual(matchingLoginChoices(Array.from({ length: 51 }, (_, i) => protectedRecord(String(i))), scope.origin), []);
});

test('credential origins match the scheme, host and port, except for standard URL normalization', () => {
  assert.equal(credentialOrigin('https://EXAMPLE.test:443/sign-in?x=1'), 'https://example.test');
  assert.equal(credentialOrigin('https://example.test:8443/sign-in'), scope.origin);
  for (const url of ['http://example.test/', 'http://localhost.evil.test/', 'https://person:secret@example.test/', 'dexerion://settings', 'data:text/html,x', 'null']) {
    assert.equal(credentialOrigin(url), null);
  }
  for (const url of ['http://localhost:3050', 'http://127.0.0.1:3050', 'http://[::1]:3050']) assert.equal(credentialOrigin(url), url);
});

test('encrypted records only open when profile, origin and username all match', () => {
  const native = backend();
  const vault = createCredentialVault(native, 'linux');
  const encrypted = vault.seal(scope, password);
  assert.ok(encrypted);
  assert.equal(Buffer.from(encrypted.data, 'base64').includes(Buffer.from(password)), false);
  assert.equal(vault.open(scope, encrypted), password);
  for (const copy of [
    { ...scope, profileId: 'profile-B' },
    { ...scope, origin: 'https://example.test' },
    { ...scope, origin: 'https://www.example.test:8443' },
    { ...scope, username: 'other' },
  ]) assert.equal(vault.open(copy, encrypted), null);
  assert.equal(createCredentialVault(backend(), 'linux').open(scope, encrypted), null);
  assert.equal(vault.open(scope, { format: encrypted.format, data: encrypted.data.slice(4) }), null);
  assert.equal(vault.open(scope, { enc: false, data: Buffer.from(password).toString('base64') }), null);
});

test('weak Linux backends, unavailable OS keychains and encryption errors fail closed', () => {
  for (const name of ['basic_text', 'unknown', '']) {
    const native = backend(name);
    native.encryptString = () => assert.fail('Never use an unprotected key provider');
    const vault = createCredentialVault(native, 'linux');
    assert.equal(vault.available(), false);
    assert.equal(vault.seal(scope, password), null);
  }
  const native = backend();
  native.isEncryptionAvailable = () => false;
  assert.equal(createCredentialVault(native, 'win32').seal(scope, password), null);
  native.isEncryptionAvailable = () => true;
  native.encryptString = () => { throw new Error('Credential store is locked'); };
  assert.equal(createCredentialVault(native, 'win32').seal(scope, password), null);
});
