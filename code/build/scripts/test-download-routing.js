'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MAX_RULES, extensionRule, storedRule, storedRules, ruleMatch, matchingRule, upsertRule, moveRule, routedDirectory, nativeDirectory, safeDownloadName, uniqueSavePath } = require('../../code/src/main/download-routing');

test('download rules accept one case-insensitive terminal extension and no path or wildcard', () => {
  assert.equal(extensionRule(' .PDF '), 'pdf');
  for (const value of ['*', '*.pdf', 'pdf,txt', 'pdf.exe', '../pdf', 'p df', 'pdf\0', 2, {}]) assert.equal(extensionRule(value), null);
  const folder = path.join(os.tmpdir(), 'rule-folder');
  assert.deepEqual(storedRule({ extension: 'PDF', folder }), { extension: 'pdf', folder });
  assert.equal(storedRule({ extension: 'pdf', folder: 'relative' }), null);
  assert.equal(storedRule({ extension: 'pdf', folder, host: 'example.test' }), null);
  assert.equal(storedRule('pdf'), null);
  assert.equal(nativeDirectory('relative'), null);
});

test('legacy rule loads without a rewrite; rules are unique, bounded and replace only a matching extension', () => {
  const folder = path.join(os.tmpdir(), 'rule-folder');
  const pdf = { extension: 'pdf', folder };
  const txt = { extension: 'txt', folder };
  assert.deepEqual(storedRules({ extension: 'PDF', folder }), [pdf]);
  assert.deepEqual(storedRules([null, pdf, { extension: 'PDF', folder: folder + '-duplicate' }, txt]), [pdf, txt]);
  assert.deepEqual(storedRules(null), []);
  const current = [pdf];
  assert.deepEqual(upsertRule(current, txt), [pdf, txt]);
  const replacement = { extension: 'pdf', folder: folder + '-new' };
  assert.deepEqual(upsertRule([pdf, txt], replacement), [replacement, txt]);
  assert.deepEqual(current, [pdf]);
  const full = Array.from({ length: MAX_RULES }, (_, i) => ({ extension: 'n' + i, folder }));
  assert.equal(upsertRule(full, pdf), null);
  assert.equal(upsertRule(full, { extension: 'n0', folder: replacement.folder })[0].folder, replacement.folder);
  assert.equal(storedRules([...full, pdf]).length, MAX_RULES);
});

test('approved download directories must still exist and resolve to the same location', t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-download-unit-'));
  t.after(() => fs.rmSync(parent, { force: true, recursive: true }));
  const folder = path.join(parent, 'chosen');
  fs.mkdirSync(folder);
  const rule = { extension: 'pdf', folder: nativeDirectory(folder) };
  const rules = [rule];
  assert.equal(routedDirectory(rules, 'reader.PDF'), rule.folder);
  assert.equal(routedDirectory(rules, 'reader.pdf.exe'), null);
  assert.equal(routedDirectory(rules, 'no-extension'), null);
  assert.equal(routedDirectory([{ site: 'example.test', folder: folder + '-missing' }, rule],
    'reader.pdf', 'https://example.test', 'https://other.test/file'), null);
  fs.rmdirSync(folder);
  assert.equal(routedDirectory(rules, 'reader.PDF'), null);
  const other = path.join(parent, 'elsewhere');
  fs.mkdirSync(other);
  fs.symlinkSync(other, folder, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(routedDirectory(rules, 'reader.PDF'), null);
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

test('site matching uses the initiator and final HTTP host, actual subdomains, and one rule order', () => {
  const folder = path.join(os.tmpdir(), 'rule-folder');
  const pdf = { extension: 'pdf', folder };
  const site = { site: 'example.test', folder: folder + '-site' };
  assert.equal(ruleMatch('site', ' https://Example.Test.:443/files '), 'example.test');
  assert.equal(ruleMatch('site', 'tést.example'), 'xn--tst-bma.example');
  assert.equal(ruleMatch('site', '[::1]:8888'), '[::1]');
  for (const input of ['*.example.test', 'https://a:b@example.test', '//example.test',
    'file://example.test', 'example.test\\foo', 'example..test', 'wrong', 'foo example.test']) {
    assert.equal(ruleMatch('site', input), null, input);
  }
  assert.deepEqual(storedRules([pdf, site, { site: 'EXAMPLE.test', folder }]), [pdf, site]);
  const ordered = [pdf, site];
  assert.equal(matchingRule(ordered, 'note.pdf', 'https://team.example.test', 'https://cdn.other.test/a'), pdf);
  const moved = moveRule(ordered, 'site:example.test', -1);
  assert.deepEqual(moved, [site, pdf]);
  assert.deepEqual(ordered, [pdf, site]);
  assert.equal(matchingRule(moved, 'note.pdf', 'https://team.example.test', 'https://cdn.other.test/a'), site);
  assert.equal(matchingRule(moved, 'note.pdf', '', 'https://cdn.example.test/a'), site);
  assert.equal(matchingRule(moved, 'note.pdf', 'https://notexample.test', 'https://example.test.other.test/a'), pdf);
  assert.equal(matchingRule(moved, 'noextension', '', 'https://example.test/a'), site);
  assert.equal(matchingRule([site], 'noextension', 'null', 'data:application/pdf,test'), undefined);
  assert.equal(matchingRule([{ site: '127.0.0.1', folder }], 'file', '', 'http://sub.127.0.0.1/a'), undefined);
  assert.equal(moveRule(moved, 'site:example.test', -1), moved);
  assert.equal(moveRule(moved, 'site:absent.test', 1), moved);
});
