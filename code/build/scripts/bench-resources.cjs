'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('@playwright/test');
const windows = process.platform === 'win32';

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
  const launchStarted = performance.now();
  try {
    app = await electron.launch({ executablePath: executable,
      args: ['--user-data-dir=' + profile, urls[0]], timeout: 120000 });
    let shell;
    for (let i = 0; i < 100 && !shell; i++) {
      shell = app.windows().find(page => /^file:.*\/shell\.html(?:[?#]|$)/.test(page.url()));
      if (!shell) await delay(100);
    }
    assert.ok(shell, 'Dexerion shell window failed to load');
    const invoke = (name, ...values) => shell.evaluate(([n, a]) => window.dexerion.invoke(n, ...a), [name, values]);
    async function waitLoaded(url) {
      for (let n = 0; n < 100; n++) {
        const ready = await app.evaluate(async ({ webContents }, address) => {
          const wc = webContents.getAllWebContents().find(w => w.getURL() === address);
          return wc && wc.executeJavaScript('document.readyState').catch(() => null);
        }, url).catch(() => null);
        if (ready === 'complete') return;
        await delay(100);
      }
      throw new Error('Fixture did not finish: ' + url);
    }
    await waitLoaded(urls[0]);
    assert.ok(requests.has('/' + trial + '/0'), 'initial URL should load on launch');
    const startupMs = requests.get('/' + trial + '/0') - launchStarted;
    let state = await invoke('dex:get-state');
    for (const tab of state.tabs) if (tab.url !== urls[0]) await invoke('dex:close-tab', tab.id);
    state = await invoke('dex:get-state');
    assert.equal(state.tabs.length, 1, 'normalize the one-tab workload');
    await delay(2500);
    const oneTab = await sample(app);
    for (const url of urls.slice(1)) {
      await invoke('dex:new-tab', url, false);
      await waitLoaded(url);
    }
    assert.equal((await invoke('dex:get-state')).tabs.length, 10);
    await delay(2500);
    const tenTabs = await sample(app);
    await app.close();
    app = null;
    return { startupMs: Math.round(startupMs), oneTab, tenTabs, profileBytes: totalFileBytes(profile) };
  } finally {
    try { if (app) await app.close(); }
    finally { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
  }
}

async function main() {
  const data = { platform: process.platform, kernel: os.release(), memoryMetric: windows ? 'working-set' : 'PSS',
    baseline: describe('baseline'), candidate: describe('candidate') };
  const requests = new Map();
  const server = http.createServer((req, res) => {
    if (!requests.has(req.url)) requests.set(req.url, performance.now());
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<title>Dexerion fixed benchmark page</title><main><h1>Field notes</h1>' +
      '<p>A little local text with no external assets.</p>'.repeat(100) + '</main>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    let trial = 0;
    for (const pair of [['baseline','candidate'],['candidate','baseline'],['baseline','candidate']]) {
      for (const label of pair) {
        const result = await run(data[label].executable, server, ++trial, requests);
        data[label].runs.push(result);
        console.log(label, JSON.stringify(result));
      }
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    delete data.baseline.executable;
    delete data.candidate.executable;
    fs.writeFileSync('dexerion-resources.json', JSON.stringify(data, null, 2) + '\n');
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
