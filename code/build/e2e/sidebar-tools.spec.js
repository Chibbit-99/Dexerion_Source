'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { sidebarSettings } = require('./sidebar-settings');
const fs = require('node:fs');

test('sidebar tools are opt-in, work in both placements and persist', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { win } = run;
  const errors = [];
  win.on('pageerror', error => errors.push(error.message));
  const dock = win.locator('#sidebar-tool-dock');
  const settings = sidebarSettings(run);
  try {
    await expect(dock).toBeHidden();
    await expect(win.locator('#sidebar-tool-inline')).toBeHidden();
    await expect(win.locator('#rail-timer')).toBeHidden();
    await expect(win.locator('#rail-tasks')).toBeHidden();
    await settings.open();
    expect(await settings.get('Focus timer placement')).toBe('off');
    await settings.set('Focus timer placement', 'inline');
    await settings.set('Quick notes placement', 'inline');
    await settings.set('Calculator placement', 'popup');
    await settings.set('Sidebar mode', 'expanded');
    await settings.close();
    await expect(win.locator('#rail-timer')).toBeVisible();
    await win.getByLabel('Local notes').fill('A persistent local note');
    await win.getByRole('button', { name: 'Save note' }).click();
    await expect(win.getByLabel('Notes status')).toHaveText('Note saved.');
    const calculator = win.getByRole('button', { name: 'Open Calculator' });
    await calculator.click();
    const dialog = win.getByRole('dialog', { name: 'Calculator' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('First number').fill('7');
    await dialog.getByLabel('Operation').selectOption('*');
    await dialog.getByLabel('Second number').fill('6');
    await expect(dialog.getByLabel('Calculator result')).toHaveText('42');
    await win.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(calculator).toBeFocused();

    // Confirm the saved choices before exercising a new renderer. Explicitly
    // flush the test profile so a busy runner cannot race Chromium's debounce.
    await expect.poll(() => win.evaluate(() => ({
      rail: JSON.parse(localStorage.getItem('dexerion.tabSidebar.v1') || '{}').railMode,
      notes: JSON.parse(localStorage.getItem('dexerion.sidebarTools.v1') || '{}').notes,
    }))).toEqual({ rail: 'expanded', notes: 'inline' });
    await run.app.evaluate(({ BrowserWindow }) => {
      const shell = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('shell.html'));
      shell.webContents.session.flushStorageData();
    });
    await win.reload({ waitUntil: 'load' });
    try {
      await expect(win.locator('#tabstrip')).toHaveClass(/rail-open/);
      await expect(win.getByLabel('Local notes')).toHaveValue('A persistent local note');
    } catch (error) {
      const restored = await win.evaluate(() => ({
        url: location.href,
        ready: document.readyState,
        bridge: Boolean(window.dexerion),
        rail: localStorage.getItem('dexerion.tabSidebar.v1'),
        placements: localStorage.getItem('dexerion.sidebarTools.v1'),
        railModule: Boolean(window.DexTabRail),
        toolsModule: Boolean(window.DexSidebarTools),
        controls: Array.from(document.querySelectorAll('[data-rail-pref]'), el => [el.dataset.railPref, el.value]),
        panels: [...document.querySelectorAll('.sidebar-tool-panel')].map(el => el.getAttribute('aria-label')),
      }));
      console.error('Sidebar tool reload:', JSON.stringify({ errors, restored }));
      throw error;
    }
    await expect(calculator).toBeVisible();
    await settings.open();
    await settings.set('Sidebar mode', 'compact');
    await settings.close();
    const notesIcon = win.getByRole('button', { name: 'Open Quick notes' });
    await expect(notesIcon).toBeVisible();
    await notesIcon.click();
    const notes = win.getByRole('dialog', { name: 'Quick notes' });
    await expect(notes.getByLabel('Local notes')).toHaveValue('A persistent local note');
    await notes.getByRole('button', { name: 'Close sidebar tool' }).click();
    await expect(notes).toBeHidden();
  } finally {
    await run.app.close();
    fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('the local tool catalog opens from compact mode', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { win } = run;
  const settings = sidebarSettings(run);
  try {
    await settings.open();
    await settings.set('Sidebar mode', 'compact');
    for (const name of ['Focus timer', 'Tasks', 'Unit converter', 'Stopwatch', 'World clock', 'Dice and coin', 'Text tools']) {
      await settings.set(name + ' placement', 'popup');
    }
    await settings.close();
    async function use(name, check) {
      const icon = win.getByRole('button', { name: 'Open ' + name, exact: true });
      await icon.click();
      const dialog = win.getByRole('dialog', { name, exact: true });
      await expect(dialog).toBeVisible();
      await check(dialog);
      await dialog.getByRole('button', { name: 'Close sidebar tool' }).click();
      await expect(dialog).toBeHidden();
    }
    await use('Focus timer', async dialog => { await expect(dialog.locator('#rt-time')).toHaveText(/\d{2}:\d{2}/); });
    await use('Tasks', async dialog => { await expect(dialog.getByRole('button', { name: 'Add task' }).first()).toBeVisible(); });
    await use('Unit converter', async dialog => {
      await dialog.getByLabel('Measurement').selectOption('Temperature');
      await dialog.getByLabel('From unit').selectOption('°F');
      await dialog.getByLabel('To unit').selectOption('°C');
      await dialog.getByLabel('Amount').fill('32');
      await expect(dialog.getByLabel('Conversion result')).toHaveText('0');
    });
    await use('Stopwatch', async dialog => {
      await dialog.getByRole('button', { name: 'Start' }).click();
      await expect(dialog.getByLabel('Elapsed time')).not.toHaveText('00:00:00');
      await dialog.getByRole('button', { name: 'Reset' }).click();
      await expect(dialog.getByLabel('Elapsed time')).toHaveText('00:00:00');
    });
    await use('World clock', async dialog => {
      await dialog.getByLabel('Time zone').selectOption('Australia/Sydney');
      await expect(dialog.getByLabel('Local time')).toHaveText(/\d+:\d{2}/);
    });
    await use('Dice and coin', async dialog => {
      await dialog.getByRole('button', { name: 'Flip coin' }).click();
      await expect(dialog.getByLabel('Roll or flip result')).toHaveText(/^(Heads|Tails)$/);
    });
    await use('Text tools', async dialog => {
      await dialog.getByLabel('Text to inspect').fill('three little words');
      await expect(dialog.getByLabel('Text counts')).toContainText('3 words');
    });
  } finally {
    await run.app.close();
    fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('Now Playing uses native audio for the current window only while its tool is visible', async () => {
  const http = require('node:http');
  const rate = 16000;
  const tone = Buffer.alloc(44 + rate * 2);
  tone.write('RIFF', 0); tone.writeUInt32LE(tone.length - 8, 4); tone.write('WAVEfmt ', 8);
  tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22);
  tone.writeUInt32LE(rate, 24); tone.writeUInt32LE(rate * 2, 28);
  tone.writeUInt16LE(2, 32); tone.writeUInt16LE(16, 34); tone.write('data', 36);
  tone.writeUInt32LE(tone.length - 44, 40);
  for (let i = 0; i < rate; i++) tone.writeInt16LE(Math.round(Math.sin(i * Math.PI * 880 / rate) * 7000), 44 + i * 2);
  const fixture = http.createServer((req, res) => {
    if (req.url === '/tone.wav') { res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.end(tone); return; }
    const quiet = req.url === '/quiet';
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>' + (quiet ? 'Muted fixture' : 'Audio fixture') +
      '</title><audio preload="auto" loop ' + (quiet ? 'muted ' : '') + 'src="/tone.wav"></audio>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win } = run;
    const settings = sidebarSettings(run);
    const invoke = (ch, ...args) => win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [ch, args]);
    const nativeAudio = (path, command) => app.evaluate(({ webContents }, [url, command]) => {
      const wc = webContents.getAllWebContents().find(item => item.getURL() === url);
      if (!wc) return null;
      if (command === 'play') return wc.executeJavaScript('document.querySelector("audio").play().then(() => true)', true);
      if (command === 'pause') return wc.executeJavaScript('document.querySelector("audio").pause()');
      return { audible: wc.isCurrentlyAudible(), muted: wc.isAudioMuted(), listeners: wc.listenerCount('audio-state-changed') };
    }, [origin + path, command]);
    await settings.open();
    expect(await settings.get('Now Playing placement')).toBe('off');
    await settings.set('Sidebar mode', 'expanded');
    await settings.set('Now Playing placement', 'popup');
    await settings.close();
    const icon = win.getByRole('button', { name: 'Open Now Playing', exact: true });
    const dialog = win.getByRole('dialog', { name: 'Now Playing' });
    await expect(icon).toBeVisible();

    const audio = await invoke('dex:new-tab', origin + '/play', false);
    await expect.poll(() => nativeAudio('/play')).toMatchObject({ listeners: 0 });
    expect(await nativeAudio('/play', 'play')).toBe(true);
    await expect.poll(() => nativeAudio('/play')).toMatchObject({ audible: true, listeners: 0 });
    await invoke('dex:new-tab', origin + '/quiet', false);
    await expect.poll(() => nativeAudio('/quiet')).not.toBeNull();
    expect(await nativeAudio('/quiet', 'play')).toBe(true);
    await invoke('dex:new-tab', 'about:blank', false);

    await icon.click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Audio fixture');
    await expect(dialog).not.toContainText('Muted fixture');
    await expect.poll(() => nativeAudio('/play')).toMatchObject({ listeners: 1 });
    await dialog.getByRole('button', { name: 'Mute Audio fixture' }).click();
    await expect.poll(() => nativeAudio('/play')).toMatchObject({ muted: true });
    await expect(dialog).toContainText('Muted');
    await dialog.getByRole('button', { name: 'Unmute Audio fixture' }).click();
    await expect.poll(() => nativeAudio('/play')).toMatchObject({ audible: true, muted: false });
    await dialog.getByRole('button', { name: 'Switch to Audio fixture' }).click();
    await expect.poll(async () => (await invoke('dex:get-state')).active).toBe(audio);
    await expect(dialog).toBeHidden();
    await expect.poll(() => nativeAudio('/play')).toMatchObject({ listeners: 0 });

    await settings.open();
    await settings.set('Now Playing placement', 'inline');
    await settings.close();
    const panel = win.locator('#sidebar-tool-inline').getByRole('region', { name: 'Now Playing' });
    await expect(panel).toContainText('Audio fixture');
    await nativeAudio('/play', 'pause');
    await expect(panel.getByRole('status')).toHaveText('No tabs are playing audio in this window.');
    await settings.open();
    await settings.set('Now Playing placement', 'off');
    await settings.close();
    await expect(panel).toBeHidden();
    await expect.poll(() => nativeAudio('/play')).toMatchObject({ listeners: 0 });
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      await new Promise(resolve => fixture.close(resolve));
    }
  }
});
