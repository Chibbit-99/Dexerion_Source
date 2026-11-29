'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { OPTIONS, readerAppearance } = require('./reader-appearance');

const MAX_BYTES = 4096;
const KIND = 'dexerion-reader-appearance';
const VERSION = 1;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function encodeReaderSettings(preferences) {
  // Only fixed Reader style choices can enter the backup.
  return JSON.stringify({ kind: KIND, version: VERSION, reader: readerAppearance(preferences) }, null, 2) + '\n';
}

function decodeReaderSettings(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) return null;
  try {
    const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!isRecord(doc) || Object.keys(doc).length !== 3 ||
        !Object.hasOwn(doc, 'kind') || doc.kind !== KIND ||
        !Object.hasOwn(doc, 'version') || doc.version !== VERSION ||
        !Object.hasOwn(doc, 'reader') || !isRecord(doc.reader)) return null;
    const values = Object.entries(doc.reader);
    if (!values.length || !values.every(([key, value]) => Object.hasOwn(OPTIONS, key) && OPTIONS[key].includes(value))) return null;
    return Object.fromEntries(values);
  } catch { return null; }
}

async function readReaderSettings(file) {
  // Reject links and special files. Limit the actual read even if the file
  // grows, and verify that open did not follow a different directory entry.
  const initial = await fs.promises.lstat(file);
  if (!initial.isFile() || initial.size > MAX_BYTES) return null;
  const fd = await fs.promises.open(file,
    fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (fs.constants.O_NOFOLLOW || 0));
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES || initial.dev !== stat.dev || initial.ino !== stat.ino) return null;
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await fd.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return decodeReaderSettings(bytes.subarray(0, offset));
  } finally { await fd.close(); }
}

async function writeReaderSettings(file, preferences, protectedRoot) {
  const dir = await fs.promises.realpath(path.dirname(file));
  if (protectedRoot) {
    const relative = path.relative(await fs.promises.realpath(protectedRoot), dir);
    if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))) {
      throw new Error('A Reader backup cannot overwrite app profile data.');
    }
  }
  const destination = path.join(dir, path.basename(file));
  // Atomically promote a staging file instead of truncating existing files
  // or writing through a selected final-component link.
  const tmp = path.join(dir, '.dexerion-reader-' + randomUUID() + '.tmp');
  const fd = await fs.promises.open(tmp, 'wx', 0o600);
  try {
    try { await fd.writeFile(encodeReaderSettings(preferences), 'utf8'); }
    finally { await fd.close(); }
    await fs.promises.rename(tmp, destination);
  } finally { await fs.promises.rm(tmp, { force: true }).catch(() => {}); }
}

module.exports = { MAX_BYTES, encodeReaderSettings, decodeReaderSettings, readReaderSettings, writeReaderSettings };
