'use strict';

// Patch disposable benchmark checkouts before packaging; neither production
// entry point contains these hooks. No dependency, IPC, URL log or profile
// data is added. The benchmark never publishes these packages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPORT = 'dex-resource-startup.json';
const MARKS = Object.freeze([
  'mainEntry', 'electronReady', 'profileLoadStarted', 'profileLoaded',
  'browserCreateStarted', 'browserCreated', 'extensionRestoreStarted',
  'extensionsRestored', 'restoreStarted', 'shellLoadStarted', 'shellDomReady',
  'shellLoaded', 'restoredTabsReady', 'firstUrlDispatched',
]);

// This function is copied to the app entry point of the temporary packages.
// Do not capture this module's locals: the two package revisions must run
// identical instrumentation independently of the Node benchmark harness.
function makeProbe(reportName, expectedMarks) {
  const path = require('node:path');
  const fromEnv = process.env.DEX_RESOURCE_STARTUP_TARGET;
  const fixture = /^http:\/\/site-0\.localhost:\d+\/\d+\/0(?:\/warm)?$/;
  const profileArg = process.argv.find(a => a.startsWith('--user-data-dir='));
  const profile = profileArg?.slice('--user-data-dir='.length);
  if (!fixture.test(fromEnv || '') || !process.argv.includes(fromEnv) || !profile ||
      !path.isAbsolute(profile) || !/^dex-resource-[a-zA-Z0-9]+$/.test(path.basename(profile))) return null;
  const marks = Object.create(null);
  const now = () => performance.timeOrigin + performance.now();
  function mark(name) {
    if (!(name in marks)) marks[name] = now();
  }
  mark('mainEntry');
  return {
    mark,
    complete: () => expectedMarks.every(name => name in marks),
    dispatched(url) { if (url === fromEnv) mark('firstUrlDispatched'); },
    save() {
      // After the timed request and tab measurements. File is consumed and
      // removed by the harness; it contains only timestamps, not URLs.
      require('node:fs').writeFileSync(path.join(profile, reportName), JSON.stringify(marks), { flag: 'wx' });
    },
  };
}

// Fail fast if a revision has a different startup shape: no partial timing
// or silent substitution with non-comparable phases.
function replaceOnce(source, anchor, replacement) {
  const first = source.indexOf(anchor);
  assert.ok(first !== -1 && source.indexOf(anchor, first + anchor.length) === -1,
    'Expected one startup anchor: ' + anchor);
  return source.replace(anchor, () => replacement);
}
function insert(source, anchor, snippet, before = true) {
  return replaceOnce(source, anchor, before ? snippet + anchor : anchor + snippet);
}

function instrument(checkout) {
  const root = path.resolve(checkout, 'code/code');
  const mainFile = path.join(root, 'main.js');
  const browserFile = path.join(root, 'src/main/browser.js');
  // A Windows checkout may use CRLF. Normalize both temporary packages
  // before checking the shared multiline anchors.
  const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  let main = read(mainFile);
  let browser = read(browserFile);
  assert.ok(!main.includes('dexResourceStartupProbe') && !browser.includes('dexResourceStartupProbe'),
    'Use clean disposable benchmark checkouts; startup hooks already exist');
  const entry = 'const { app, session, protocol } = require(\'electron\');';
  const browserCreate = "  browser = createBrowser({ profile, extensions, permissions, sessionModule: require('electron'), ai });";
  main = insert(main, entry, 'const dexResourceStartupProbe = (' + makeProbe.toString() + ')(' +
    JSON.stringify(REPORT) + ', ' + JSON.stringify(MARKS) + ');\n');
  main = insert(main, entry,
    "\nif (dexResourceStartupProbe) {\n" +
    "  // Read directly by Playwright's main-process test handle, not IPC.\n" +
    "  app.dexResourceStartupComplete = dexResourceStartupProbe.complete;\n" +
    "  app.once('will-quit', () => dexResourceStartupProbe.save());\n" +
    "}", false);
  const marks = [
    ['  await app.whenReady();', 'electronReady', false],
    ['  profile.load();', 'profileLoadStarted', true],
    ['  profile.load();', 'profileLoaded', false],
    [browserCreate, 'browserCreateStarted', true],
    [browserCreate, 'browserCreated', false],
    ['  await extensions.restore();', 'extensionRestoreStarted', true],
    ['  await extensions.restore();', 'extensionsRestored', false],
    ['  browser.restoreSessionOrNewTab({', 'restoreStarted', true],
  ];
  for (const [anchor, event, before] of marks) {
    const mark = '  dexResourceStartupProbe?.mark(' + JSON.stringify(event) + ');';
    main = insert(main, anchor, before ? mark + '\n' : '\n' + mark, before);
  }
  main = main.replace(browserCreate, browserCreate.replace(' ai });', ' ai, dexResourceStartupProbe });'));
  const signature = 'function createBrowser({ profile, extensions, permissions, sessionModule, ai }) {';
  browser = replaceOnce(browser, signature, signature.replace(' ai })', ' ai, dexResourceStartupProbe })'));
  browser = insert(browser, "    win.loadFile(\n      path.join(__dirname, '../renderer/shell.html'),",
    '    dexResourceStartupProbe?.mark("shellLoadStarted");\n' +
    '    if (dexResourceStartupProbe) win.webContents.once("dom-ready", () => dexResourceStartupProbe.mark("shellDomReady"));\n');
  browser = insert(browser, "    // Defer tab creation until shell is ready.\n    win.webContents.once('did-finish-load', () => {",
    '\n      dexResourceStartupProbe?.mark("shellLoaded");', false);
  browser = insert(browser, "      if (typeof opts.onReady === 'function') { try { opts.onReady(id); } catch {} }",
    '      dexResourceStartupProbe?.mark("restoredTabsReady");\n');
  const legacyDispatch = '    if (!lazy) wc.loadURL(target).catch(() => {});';
  if (browser.includes(legacyDispatch)) {
    browser = insert(browser, legacyDispatch, '    if (!lazy) dexResourceStartupProbe?.dispatched(target);\n');
  } else {
    // Workspaces avoid constructing a view for a lazy tab. The requested
    // external tab still takes this immediate foreground load path.
    const foreground = '      view.setVisible(false);\n';
    const directLoad = 'view.webContents.loadURL(target).catch(() => {});';
    const variants = [
      foreground + '      ' + directLoad,
      foreground + '      if (opts.explicitAddress) loadExplicitTabAddress(st, st.tabs.get(tabId), target);\n' +
        '      else ' + directLoad,
    ].filter(anchor => browser.includes(anchor));
    assert.ok(variants.length === 1, 'Expected one foreground new-tab dispatch shape');
    const [anchor] = variants;
    browser = replaceOnce(browser, anchor, foreground +
      '      dexResourceStartupProbe?.dispatched(target);\n' + anchor.slice(foreground.length));
  }
  // Write only after all shared anchors were validated.
  fs.writeFileSync(mainFile, main);
  fs.writeFileSync(browserFile, browser);
}

function startupBreakdown(raw, launchAt, requestAt) {
  assert.ok(Number.isFinite(launchAt) && Number.isFinite(requestAt) && requestAt >= launchAt,
    'Invalid harness launch/request timing');
  for (const key of MARKS) assert.ok(Number.isFinite(raw?.[key]), 'Missing startup phase: ' + key);
  const round = n => Math.round(n * 10) / 10;
  const atMs = Object.fromEntries(MARKS.map(key => [key, round(raw[key] - launchAt)]));
  const t = (event, origin) => round(raw[event] - raw[origin]);
  return { atMs, intervalsMs: {
    harnessToMainEntry: round(raw.mainEntry - launchAt),
    electronReadyAfterEntry: t('electronReady', 'mainEntry'),
    readyToProfileRead: t('profileLoadStarted', 'electronReady'),
    profileRead: t('profileLoaded', 'profileLoadStarted'),
    browserConstruction: t('browserCreated', 'browserCreateStarted'),
    extensionRestore: t('extensionsRestored', 'extensionRestoreStarted'),
    restoreToShellLoad: t('shellLoadStarted', 'restoreStarted'),
    shellLoadToDomReady: t('shellDomReady', 'shellLoadStarted'),
    shellDomReadyToLoaded: t('shellLoaded', 'shellDomReady'),
    shellLoadedToRestoredTabs: t('restoredTabsReady', 'shellLoaded'),
    restoredTabsToUrlDispatch: t('firstUrlDispatched', 'restoredTabsReady'),
    launchToUrlDispatch: round(raw.firstUrlDispatched - launchAt),
    urlDispatchToRequest: round(requestAt - raw.firstUrlDispatched),
  } };
}

if (require.main === module) {
  const checkouts = process.argv.slice(2);
  assert.ok(checkouts.length, 'Pass one or more disposable benchmark checkout paths');
  for (const checkout of checkouts) instrument(checkout);
}

module.exports = { REPORT, MARKS, instrument, startupBreakdown };
