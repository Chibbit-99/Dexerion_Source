'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { MARKS, REPORT, instrument, startupBreakdown } = require('./instrument-resource-startup.cjs');
const source = path.resolve(__dirname, '../../code');

test('timing splits bootstrap, shell and HTTP dispatch without assuming event order', () => {
  const marks = Object.fromEntries(MARKS.map((key, index) => [key, 1100 + index * 10]));
  marks.firstUrlDispatched = 1185; // the baseline can dispatch before shell readiness
  const result = startupBreakdown(marks, 1000, 1210);
  assert.equal(result.atMs.mainEntry, 100);
  assert.equal(result.intervalsMs.electronReadyAfterEntry, 10);
  assert.equal(result.intervalsMs.restoredTabsToUrlDispatch, -35);
  assert.equal(result.intervalsMs.urlDispatchToRequest, 25);
  assert.equal(result.intervalsMs.launchToUrlDispatch + result.intervalsMs.urlDispatchToRequest, 210);
  delete marks.shellLoaded;
  assert.throws(() => startupBreakdown(marks, 1000, 1210), /Missing startup phase: shellLoaded/);
});

test('hook generation leaves sources untouched and records only the opted-in fixture', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-phase-test-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-resource-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  });
  const target = path.join(root, 'code/code');
  const mainPath = path.join(source, 'main.js');
  const original = fs.readFileSync(mainPath, 'utf8');
  fs.mkdirSync(path.join(target, 'src/main'), { recursive: true });
  fs.writeFileSync(path.join(target, 'main.js'), original.replace(/\r?\n/g, '\r\n'));
  fs.copyFileSync(path.join(source, 'src/main/browser.js'), path.join(target, 'src/main/browser.js'));
  instrument(root);
  assert.equal(fs.readFileSync(mainPath, 'utf8'), original);
  const main = fs.readFileSync(path.join(target, 'main.js'), 'utf8');
  // Parsing source and exercising the injected probe separately does not
  // require Electron or start a real user profile.
  const browser = fs.readFileSync(path.join(target, 'src/main/browser.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(main));
  assert.doesNotThrow(() => new vm.Script(browser));
  assert.throws(() => instrument(root), /hooks already exist/);

  const start = main.indexOf('const dexResourceStartupProbe');
  const end = main.indexOf('const { app, session, protocol }');
  const probe = main.slice(start, end) + '\ndexResourceStartupProbe';
  let tick = 10;
  const url = 'http://site-0.localhost:8765/1/0/warm';
  const processMock = { env: {}, argv: ['electron', '--user-data-dir=' + profile, url] };
  const context = { require, process: processMock, performance: { timeOrigin: 1000, now: () => tick++ } };
  assert.equal(vm.runInNewContext(probe, { ...context }), null, 'ordinary launch must not use a probe');
  processMock.env.DEX_RESOURCE_STARTUP_TARGET = url;
  const installed = vm.runInNewContext(probe, { ...context });
  installed.dispatched('http://site-0.localhost:8765/2/0');
  installed.mark('shellLoaded');
  installed.dispatched(url);
  installed.mark('shellLoaded'); // one marker per phase, across multiple shells
  installed.save();
  const report = fs.readFileSync(path.join(profile, REPORT), 'utf8');
  assert.deepEqual(JSON.parse(report), { mainEntry: 1010, shellLoaded: 1011, firstUrlDispatched: 1012 });
  assert.equal(report.includes(url), false);
  // A baseline may have dispatched while the shell is still loading; the
  // harness must not close it before it can report those untimed phases.
  assert.equal(installed.complete(), false);
  for (const name of MARKS) installed.mark(name);
  assert.equal(installed.complete(), true);
});
