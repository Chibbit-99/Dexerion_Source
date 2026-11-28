'use strict';

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { promisify } = require('node:util');
const { expect, test } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { expectedRegistration } = require('./windows-registration-fixture');

const exec = promisify(execFile);
const executable = process.env.DEX_E2E_PACKAGED_EXECUTABLE;
test.skip(process.platform !== 'win32' || !executable || process.env.GITHUB_ACTIONS !== 'true',
  'Uses the disposable installed Windows runner HKCU, never a local developer profile');

async function powershellJson(source) {
  const script = Buffer.from(`
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $ErrorActionPreference = 'Stop'
    ${source}
  `, 'utf16le').toString('base64');
  const { stdout } = await exec('pwsh.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', script],
    { encoding: 'utf8', windowsHide: true, timeout: 40000 });
  return JSON.parse(stdout.trim());
}

async function readValues(rows) {
  const input = Buffer.from(JSON.stringify(rows.map(([key, name]) => [key, name])), 'utf8').toString('base64');
  // .NET reads raw values and exact registry types, avoiding reg.exe's
  // localized output and console codepage for an international install path.
  return powershellJson(`
    $items = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${input}')))
    $values = foreach ($item in $items) {
      $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey([string]$item[0])
      $name = [string]$item[1]
      $value = $null
      $kind = $null
      if ($key) {
        try {
          if ($key.GetValueNames() -contains $name) {
            $kind = [string]$key.GetValueKind($name)
            $value = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
          }
        } finally { $key.Dispose() }
      }
      [pscustomobject]@{ value = $value; kind = $kind }
    }
    ConvertTo-Json -InputObject @($values) -Compress
  `);
}

async function sendSecondInstance(profile, urls) {
  const args = ['--user-data-dir=' + profile, '--gpu=off', ...urls].map(argument => {
    assert.ok(!/["\r\n]/.test(argument), 'test fixture must be safe to quote as a Windows argv value');
    return '"' + argument + '"';
  });
  const input = Buffer.from(JSON.stringify({ executable, cwd: path.dirname(executable), args }), 'utf8').toString('base64');
  // Use the Windows native launcher, not Node's capture pipes on the GUI exe.
  // Start-Process handles a Unicode executable path separately from its argv.
  return powershellJson(`
    $request = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${input}')))
    $proc = Start-Process -FilePath $request.executable -WorkingDirectory $request.cwd -ArgumentList ([string[]]$request.args) -PassThru
    if (-not $proc.WaitForExit(25000)) {
      Stop-Process -Id $proc.Id -Force
      throw 'The test secondary browser process did not exit'
    }
    [pscustomobject]@{ code = $proc.ExitCode } | ConvertTo-Json -Compress
  `);
}

test('installed registration leaves UserChoice intact and still handles first and later links', async () => {
  const urlChoice = scheme => 'Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\' + scheme + '\\UserChoice';
  const fileChoice = extension => 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\' + extension + '\\UserChoice';
  const choices = [urlChoice('http'), urlChoice('https'), fileChoice('.htm'), fileChoice('.html'), fileChoice('.xhtml')]
    .flatMap(key => [[key, 'ProgId'], [key, 'Hash']]);
  const before = await readValues(choices);
  const seen = new Set();
  const server = http.createServer((req, response) => {
    seen.add(req.url);
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.end('<title>Local launch fixture</title><main>Ready</main>');
  });
  let run;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const first = '/first?q=a%20b&src=windows';
    const second = '/second';
    const third = '/third?other=2';
    run = await launchDexerion({ attempts: 1, args: [origin + first] });
    const { app, win, profile } = run;
    const invoke = channel => win.evaluate(name => window.dexerion.invoke(name), channel);
    const active = async () => {
      const state = await invoke('dex:get-state');
      return state.tabs.find(tab => tab.id === state.active)?.url;
    };
    await expect.poll(() => seen.has(first)).toBe(true);
    await expect.poll(active).toBe(origin + first);
    const actualExe = await app.evaluate(({ app }) => app.getPath('exe'));
    assert.equal(path.resolve(actualExe).toLowerCase(), path.resolve(executable).toLowerCase());
    const entries = expectedRegistration(actualExe);
    expect(entries).toHaveLength(16);
    const registered = await readValues(entries);
    expect(registered).toEqual(entries.map(([, , value]) => ({ value, kind: 'String' })));

    const httpDefault = before[0].value || '';
    const httpsDefault = before[2].value || '';
    expect(await invoke('dex:default-status')).toMatchObject({
      supported: true, registered: true, http: httpDefault, https: httpsDefault,
      isDefault: httpDefault === 'DexerionHTML' && httpsDefault === 'DexerionHTML',
    });
    const localFile = path.join(profile, 'launch fixture.html');
    const localUrl = pathToFileURL(localFile).href;
    fs.writeFileSync(localFile, '<title>Local HTML launch fixture</title><main>Ready</main>');
    const primaryPaths = await app.evaluate(({ app }, localPath) => {
      app.dexNativeTestHandoffs = [];
      app.on('second-instance', (_event, args, cwd) => {
        app.dexNativeTestHandoffs.push({ cwd, profileArg: args.find(arg => arg.startsWith('--user-data-dir=')),
          urls: args.filter(arg => arg === localPath || String(arg).startsWith('http://127.0.0.1:')) });
      });
      return { userData: app.getPath('userData'), cwd: process.cwd() };
    }, localFile);
    const secondaryExit = await sendSecondInstance(primaryPaths.userData, [origin + second, localFile, origin + third]);
    // A secondary process's numeric exit code is not the delivery API.
    // Diagnose it, but verify the original process actually got the argv.
    console.log('Secondary process status:', JSON.stringify(secondaryExit));
    try {
      await expect.poll(() => app.evaluate(({ app }) => app.dexNativeTestHandoffs.flatMap(handoff => handoff.urls)))
        .toEqual([origin + second, localFile, origin + third]);
    } finally {
      const handoffs = await app.evaluate(({ app }) => app.dexNativeTestHandoffs);
      console.log('Native handoff paths:', JSON.stringify({ primary: { requestedProfile: profile, ...primaryPaths },
        secondaryRequested: { profile: primaryPaths.userData, cwd: path.dirname(executable) },
        callbacks: handoffs.length, handoffs }));
    }
    expect(Number.isInteger(secondaryExit.code)).toBe(true);
    await expect.poll(() => seen.has(second) && seen.has(third)).toBe(true);
    await expect.poll(active).toBe(origin + third);
    const original = await invoke('dex:get-state');
    expect(original.tabs.map(tab => tab.url)).toEqual(expect.arrayContaining([origin + second, localUrl, origin + third]));
    await expect.poll(() => app.evaluate(({ webContents }, url) => webContents.getAllWebContents()
      .find(wc => !wc.isDestroyed() && wc.getURL() === url)?.getTitle(), localUrl)).toBe('Local HTML launch fixture');
    expect(await readValues(choices)).toEqual(before);
    expect(await readValues(entries)).toEqual(registered);
  } finally {
    if (run) {
      try { await run.app.close(); }
      finally { fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    }
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
