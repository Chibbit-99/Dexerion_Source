'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('@playwright/test');
const { REPORT: STARTUP_REPORT, startupBreakdown } = require('./instrument-resource-startup.cjs');
const windows = process.platform === 'win32';
const phaseProbe = process.env.DEX_RESOURCE_STARTUP_PHASES === '1';
const epochNow = () => performance.timeOrigin + performance.now();
const IDLE_MS = 20000;
const SETTLE_MS = 2500;
const SIMULATED_IDLE_MS = 60 * 60 * 1000;
const ORDER = [['baseline','candidate'],['candidate','baseline'],['baseline','candidate']];
const CARD_CSS = 'body{font:16px system-ui;max-width:70rem;margin:2rem auto}' +
  'main{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:1rem}' +
  'article,section{padding:1rem;border:1px solid #888;border-radius:6px}' +
  'table{border-collapse:collapse}td,th{padding:.5rem;border-bottom:1px solid #ccc}img{width:100%;height:auto}';
const sampleChart = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 240">' +
  Array.from({ length: 28 }, (_, i) => '<rect fill="#197aaf" x="' + (i * 17) + '" y="' +
    (70 + (i * 43) % 120) + '" width="12" height="180"/>').join('') + '</svg>';

function fixturePage(index, trial) {
  const begin = '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<title>Local benchmark page ' + index + '</title><link rel="stylesheet" href="/asset.css">';
  const article = '<article><h2>Field notes</h2><p>Read, search and scroll these offline sample notes.</p>' +
    '<p>The page includes deterministic text, styles and small local visual assets.</p></article>';
  const table = '<section><h2>Project board</h2><table><thead><tr><th>Task</th><th>Status</th></tr></thead><tbody>' +
    Array.from({ length: 24 }, (_, i) => '<tr><td>Sample task ' + i + '</td><td>Ready</td></tr>').join('') + '</tbody></table></section>';
  const form = '<section><h2>Search locally</h2><label>Filter <input type="search" value="sample"></label>' +
    '<label>View <select><option>All</option><option>Open</option></select></label></section>';
  const cards = '<section><h2>Local dashboard chart</h2><img width="480" height="240" alt="Example chart" src="/asset.svg?trial=' + trial + '"></section>';
  const content = index % 3 === 0 ? article.repeat(60) :
    index % 3 === 1 ? form + table.repeat(10) : cards.repeat(24);
  return begin + '<body><h1>Local browser workload</h1><main>' + content + '</main></body></html>';
}

function totalFileBytes(dir) {
  let total = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, ent.name);
    if (ent.isDirectory()) total += totalFileBytes(file);
    else if (ent.isFile()) total += fs.statSync(file).size;
  }
  return total;
}

function describe(label) {
  const dist = path.resolve(label, 'code/build/dist');
  const program = path.join(dist, windows ? 'win-unpacked' : 'linux-unpacked');
  const suffixes = windows ? ['.exe'] : ['.deb', '.AppImage'];
  const bytes = {};
  for (const suffix of suffixes) {
    const matches = fs.readdirSync(dist).filter(file => file.endsWith(suffix));
    assert.equal(matches.length, 1, 'expected one ' + suffix + ' in ' + label);
    bytes[suffix.slice(1)] = fs.statSync(path.join(dist, matches[0])).size;
  }
  return { commit: execFileSync('git', ['-C', label, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    executable: path.join(program, windows ? 'Dexerion.exe' : 'dexerion'),
    unpackedBytes: totalFileBytes(program), downloadBytes: bytes, runs: [] };
}

async function sample(app) {
  const metrics = await app.evaluate(({ app }) => app.getAppMetrics());
  let totalKiB = 0, privateKiB = 0;
  for (const metric of metrics) {
    if (windows) {
      totalKiB += metric.memory.workingSetSize || 0;
      privateKiB += metric.memory.privateBytes || 0;
    } else {
      let data;
      try { data = fs.readFileSync('/proc/' + metric.pid + '/smaps_rollup', 'utf8'); }
      catch (err) { if (err.code === 'ENOENT' || err.code === 'ESRCH') continue; throw err; }
      totalKiB += Number(data.match(/^Pss:\s+(\d+)/m)?.[1] || 0);
    }
  }
  assert.ok(totalKiB > 0);
  return { totalKiB, privateKiB: windows ? privateKiB : null, processCount: metrics.length };
}

async function run(executable, server, trial, requests) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-resource-'));
  const urls = Array.from({ length: 10 }, (_, i) => 'http://site-' + i + '.localhost:' +
    server.address().port + '/' + trial + '/' + i);
  let app;
  const launch = url => electron.launch({ executablePath: executable,
    args: ['--user-data-dir=' + profile, url], timeout: 120000,
    ...(phaseProbe ? { env: { ...process.env, DEX_RESOURCE_STARTUP_TARGET: url } } : {}),
  });
  const collectPhases = (start, request) => {
    const file = path.join(profile, STARTUP_REPORT);
    const breakdown = startupBreakdown(JSON.parse(fs.readFileSync(file, 'utf8')), start, request);
    fs.unlinkSync(file);
    return breakdown;
  };
  async function waitToCloseInstrumentedApp() {
    if (!phaseProbe) return;
    // The baseline can finish the external request while its shell is still
    // loading. Keep it alive for unrelated, untimed markers; the fixture
    // request timestamp was already captured by the server in either case.
    for (let n = 0; n < 100; n++) {
      const ready = await app.evaluate(({ app }) => app.dexResourceStartupComplete?.());
      if (ready === true) return;
      assert.equal(ready, false, 'The packaged app is missing benchmark startup instrumentation');
      await delay(50);
    }
    throw new Error('Incomplete startup phase markers before closing the benchmark app');
  }
  const launchStarted = epochNow();
  try {
    app = await launch(urls[0]);
    let shell;
    for (let i = 0; i < 100 && !shell; i++) {
      shell = app.windows().find(page => /^file:.*\/shell\.html(?:[?#]|$)/.test(page.url()));
      if (!shell) await delay(100);
    }
    assert.ok(shell, 'Dexerion shell window failed to load');
    const invoke = (name, ...values) => shell.evaluate(([n, a]) => window.dexerion.invoke(n, ...a), [name, values]);
    async function waitLoaded(url, visible = false) {
      for (let n = 0; n < 100; n++) {
        const ready = await app.evaluate(async ({ webContents, BrowserWindow }, [address, requireVisible]) => {
          const wc = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getURL() === address);
          if (requireVisible && !BrowserWindow.getAllWindows().some(w => !w.isDestroyed() &&
              w.isVisible() && w.contentView.children.some(v => v.webContents === wc && v.getVisible()))) return null;
          return wc && wc.executeJavaScript('document.readyState').catch(() => null);
        }, [url, visible]).catch(() => null);
        if (ready === 'complete') return;
        await delay(100);
      }
      throw new Error('Fixture did not finish: ' + url);
    }
    await waitLoaded(urls[0]);
    assert.ok(requests.has('/' + trial + '/0'), 'initial URL should load on launch');
    const firstRequest = requests.get('/' + trial + '/0');
    const startupMs = firstRequest - launchStarted;
    // Startup hooks in older/newer builds can add a startup tab after the
    // requested URL commits, or route the same URL into two tab IDs. Wait
    // for a one-tab state and recheck after settling based on stable IDs.
    let ready = false;
    let state = null;
    for (let tries = 0; tries < 20; tries++) {
      state = await invoke('dex:get-state');
      const keeping = state.tabs.find(tab => tab.url === urls[0] && tab.id === state.active) ||
        state.tabs.find(tab => tab.url === urls[0]);
      if (!keeping) { await delay(150); continue; }
      for (const tab of state.tabs) if (tab.id !== keeping.id) await invoke('dex:close-tab', tab.id);
      if ((await invoke('dex:get-state')).active !== keeping.id) await invoke('dex:activate-tab', keeping.id);
      await delay(tries === 0 ? SETTLE_MS : 300);
      state = await invoke('dex:get-state');
      if (state.tabs.length === 1 && state.tabs[0].id === keeping.id && state.active === keeping.id) {
        ready = true;
        break;
      }
    }
    assert.ok(ready, 'normalize the one-tab workload: ' + JSON.stringify(state?.tabs.map(t => t.url)));
    const oneTab = await sample(app);
    for (const url of urls.slice(1)) {
      await invoke('dex:new-tab', url, false);
      await waitLoaded(url);
    }
    assert.equal((await invoke('dex:get-state')).tabs.length, 10);
    await delay(SETTLE_MS);
    const tenTabs = await sample(app);
    await delay(IDLE_MS);
    const tenTabsIdle = await sample(app);
    const first = (await invoke('dex:get-state')).tabs.find(tab => tab.url === urls[0]);
    assert.ok(first, 'benchmark tab remains in its profile');
    const switchStarted = performance.now();
    await invoke('dex:activate-tab', first.id);
    await waitLoaded(urls[0], true);
    assert.equal((await invoke('dex:get-state')).active, first.id);
    const switchMs = Math.round(performance.now() - switchStarted);

    // Exercise the existing idle/sleep policy without spending an hour on
    // each trial. This is separate from the actual elapsed idle checkpoint.
    // The browser still uses its normal eligibility and teardown logic.
    const sleepingUrls = urls.slice(1);
    const sleepSetup = await invoke('dex:debloat-set-idle', { ageMs: SIMULATED_IDLE_MS });
    assert.equal(sleepSetup?.count, urls.length, 'all benchmark tabs must participate');
    assert.equal((await invoke('dex:debloat-sweep'))?.ok, true, 'idle sweep completed');
    const asleep = await invoke('dex:get-state');
    assert.equal(asleep.active, first.id, 'the active tab must stay selected');
    assert.equal(asleep.tabs.find(t => t.id === first.id)?.sleeping, false, 'keep the active tab awake');
    assert.deepEqual(asleep.tabs.filter(t => t.sleeping).map(t => t.url).sort(), [...sleepingUrls].sort());
    // A tab flag alone does not prove teardown. Sample only after the old
    // WebContents for all nine discarded documents have actually gone away.
    let remaining = sleepingUrls.length;
    for (let n = 0; n < 60 && remaining; n++) {
      remaining = await app.evaluate(({ webContents }, addresses) => webContents.getAllWebContents()
        .filter(wc => !wc.isDestroyed() && addresses.includes(wc.getURL())).length, sleepingUrls);
      if (remaining) await delay(100);
    }
    assert.equal(remaining, 0, 'discarded documents no longer have WebContents');
    await waitLoaded(urls[0], true);
    await delay(SETTLE_MS);
    const tenTabsSleeping = await sample(app);
    const toWake = asleep.tabs.find(tab => tab.url === sleepingUrls[0]);
    assert.ok(toWake);
    const wakeStarted = performance.now();
    await invoke('dex:activate-tab', toWake.id);
    await waitLoaded(sleepingUrls[0], true);
    const wakes = await invoke('dex:get-state');
    assert.equal(wakes.active, toWake.id);
    assert.equal(wakes.tabs.find(t => t.id === toWake.id)?.sleeping, false);
    assert.equal(wakes.tabs.filter(t => t.sleeping).length, sleepingUrls.length - 1,
      'waking one tab does not wake unrelated documents');
    const sleptTabWakeMs = Math.round(performance.now() - wakeStarted);
    // Leave the same tab selected for the existing warm-start measurement.
    await invoke('dex:activate-tab', first.id);
    await waitLoaded(urls[0], true);
    await waitToCloseInstrumentedApp();
    await app.close();
    app = null;
    const freshStartupPhases = phaseProbe ? collectPhases(launchStarted, firstRequest) : null;
    const profileBytes = totalFileBytes(profile);
    // Warm app/profile restart with the same scenario but a new URL to
    // measure a fresh request, not a visit satisfied from Chromium's cache.
    const warmUrl = new URL(urls[0]);
    warmUrl.pathname += '/warm';
    const warmStarted = epochNow();
    app = await launch(warmUrl.href);
    await waitLoaded(warmUrl.href);
    assert.ok(requests.has(warmUrl.pathname), 'warm launch URL should be requested');
    const warmRequest = requests.get(warmUrl.pathname);
    const warmStartupMs = Math.round(warmRequest - warmStarted);
    await waitToCloseInstrumentedApp();
    await app.close();
    app = null;
    const warmStartupPhases = phaseProbe ? collectPhases(warmStarted, warmRequest) : null;
    return { startupMs: Math.round(startupMs), warmStartupMs, recentTabSwitchMs: switchMs, sleptTabWakeMs,
      ...(phaseProbe ? { freshStartupPhases, warmStartupPhases } : {}),
      oneTab, tenTabs, tenTabsIdle, tenTabsSleeping, sleepingTabs: sleepingUrls.length, profileBytes };
  } finally {
    try { if (app) await app.close(); }
    finally { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
  }
}

async function main() {
  const data = { schema: 4, platform: process.platform, kernel: os.release(), memoryMetric: windows ? 'working-set' : 'PSS',
    workload: { name: 'mixed fixture tabs', idleMs: IDLE_MS, simulatedIdleMs: SIMULATED_IDLE_MS, settleMs: SETTLE_MS, order: ORDER },
    baseline: describe('baseline'), candidate: describe('candidate') };
  const requests = new Map();
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const route = pathname.match(/^\/(\d+)\/(\d)(?:\/warm)?$/);
    if (route) {
      if (!requests.has(pathname)) requests.set(pathname, epochNow());
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fixturePage(Number(route[2]), Number(route[1])));
    } else if (pathname === '/asset.css' || pathname === '/asset.svg') {
      const css = pathname.endsWith('.css');
      res.writeHead(200, { 'Content-Type': css ? 'text/css; charset=utf-8' : 'image/svg+xml', 'Cache-Control': 'public, max-age=300' });
      res.end(css ? CARD_CSS : sampleChart);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    let trial = 0;
    for (const pair of ORDER) {
      for (const label of pair) {
        const result = await run(data[label].executable, server, ++trial, requests);
        data[label].runs.push(result);
        console.log(label, JSON.stringify(result));
      }
    }
    const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const summary = runs => Object.fromEntries(Object.entries({
      freshProfileStartupMs: r => r.startupMs,
      warmedProfileRestartMs: r => r.warmStartupMs,
      recentTabSwitchMs: r => r.recentTabSwitchMs,
      sleptTabWakeMs: r => r.sleptTabWakeMs,
      oneTabKiB: r => r.oneTab.totalKiB,
      tenTabsKiB: r => r.tenTabs.totalKiB,
      tenTabsIdleKiB: r => r.tenTabsIdle.totalKiB,
      tenTabsSleepingKiB: r => r.tenTabsSleeping.totalKiB,
      ...(windows ? { tenTabsSleepingPrivateKiB: r => r.tenTabsSleeping.privateKiB } : {}),
      profileBytes: r => r.profileBytes,
    }).map(([key, pick]) => [key, median(runs.map(pick))]));
    data.medians = { baseline: summary(data.baseline.runs), candidate: summary(data.candidate.runs) };
    if (phaseProbe) {
      const phaseMedians = (runs, key) => Object.fromEntries(
        Object.keys(runs[0][key].intervalsMs).map(name => [name, median(runs.map(r => r[key].intervalsMs[name]))]));
      data.startupPhaseMedians = Object.fromEntries(['baseline', 'candidate'].map(label => [label, {
        fresh: phaseMedians(data[label].runs, 'freshStartupPhases'),
        warm: phaseMedians(data[label].runs, 'warmStartupPhases'),
      }]));
      console.log('startup phase medians', JSON.stringify(data.startupPhaseMedians));
    }
    console.log('medians', JSON.stringify(data.medians));
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    delete data.baseline.executable;
    delete data.candidate.executable;
    fs.writeFileSync('dexerion-resources.json', JSON.stringify(data, null, 2) + '\n');
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
