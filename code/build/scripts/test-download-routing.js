'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { extensionRule, storedRule, routedDirectory, nativeDirectory, safeDownloadName, uniqueSavePath } = require('../../code/src/main/download-routing');

test('download rules accept one case-insensitive terminal extension and no path or wildcard', () => {
  assert.equal(extensionRule(' .PDF '), 'pdf');
  for (const value of ['*', '*.pdf', 'pdf,txt', 'pdf.exe', '../pdf', 'p df', 'pdf\0', 2, {}]) assert.equal(extensionRule(value), null);
  const folder = path.join(os.tmpdir(), 'rule-folder');
  assert.deepEqual(storedRule({ extension: 'PDF', folder }), { extension: 'pdf', folder });
  assert.equal(storedRule({ extension: 'pdf', folder: 'relative' }), null);
  assert.equal(storedRule({ extension: 'pdf', folder, host: 'example.test' }), null);
  assert.equal(nativeDirectory('relative'), null);
});

test('approved download directories must still exist and resolve to the same location', t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-download-unit-'));
  t.after(() => fs.rmSync(parent, { force: true, recursive: true }));
  const folder = path.join(parent, 'chosen');
  fs.mkdirSync(folder);
  const rule = { extension: 'pdf', folder: nativeDirectory(folder) };
  assert.equal(routedDirectory(rule, 'reader.PDF'), rule.folder);
  assert.equal(routedDirectory(rule, 'reader.pdf.exe'), null);
  assert.equal(routedDirectory(rule, 'no-extension'), null);
  fs.rmdirSync(folder);
  assert.equal(routedDirectory(rule, 'reader.PDF'), null);
  const other = path.join(parent, 'elsewhere');
  fs.mkdirSync(other);
  fs.symlinkSync(other, folder, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(routedDirectory(rule, 'reader.PDF'), null);
});

test('safe save paths strip path pieces and avoid files, links, and active downloads', t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-download-unit-'));
  t.after(() => fs.rmSync(parent, { force: true, recursive: true }));
  assert.equal(safeDownloadName('C:\\web\\..\\report.pdf'), 'report.pdf');
  assert.equal(safeDownloadName('../../report.pdf'), 'report.pdf');
  assert.equal(safeDownloadName('report.pdf:stream'), 'report.pdf_stream');
  assert.equal(safeDownloadName('Con.txt'), '_Con.txt');
  assert.equal(safeDownloadName('..'), 'download');
  fs.writeFileSync(path.join(parent, 'report.pdf'), 'original');
  const running = [path.join(parent, process.platform === 'win32' ? 'report (1).PDF' : 'report (1).pdf')];
  assert.equal(uniqueSavePath(parent, 'report.pdf', running), path.join(parent, 'report (2).pdf'));
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(parent, 'missing.pdf'), path.join(parent, 'report (2).pdf'));
    assert.equal(uniqueSavePath(parent, 'report.pdf', running), path.join(parent, 'report (3).pdf'));
    assert.equal(fs.existsSync(path.join(parent, 'missing.pdf')), false);
  }
});
