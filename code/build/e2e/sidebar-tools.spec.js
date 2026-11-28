'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const fs = require('node:fs');

test('sidebar tools are opt-in, work in both placements and persist', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { win } = run;
  const errors = [];
  win.on('pageerror', error => errors.push(error.message));
  const dock = win.locator('#sidebar-tool-dock');
  const settings = win.getByRole('button', { name: 'Tab sidebar settings' });
  const placement = name => win.getByLabel(name + ' placement');
  async function configure() {
    await settings.click();
    const summary = win.locator('#sidebar-tool-settings summary');
    if (!(await win.locator('#sidebar-tool-settings').getAttribute('open') !== null)) await summary.click();
  }
  try {
    await expect(dock).toBeHidden();
    await expect(win.locator('#sidebar-tool-inline')).toBeHidden();
    await expect(win.locator('#rail-timer')).toBeHidden();
    await expect(win.locator('#rail-tasks')).toBeHidden();
    await configure();
    await expect(placement('Focus timer')).toHaveValue('off');
    await placement('Focus timer').selectOption('inline');
    await placement('Quick notes').selectOption('inline');
    await placement('Calculator').selectOption('popup');
    await win.getByLabel('Sidebar mode').selectOption('expanded');
    await settings.click();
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
    await configure();
    await win.getByLabel('Sidebar mode').selectOption('compact');
    await settings.click();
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
  const settings = win.getByRole('button', { name: 'Tab sidebar settings' });
  try {
    await settings.click();
    await win.getByLabel('Sidebar mode').selectOption('compact');
    await win.locator('#sidebar-tool-settings summary').click();
    for (const name of ['Focus timer', 'Tasks', 'Unit converter', 'Stopwatch', 'World clock', 'Dice and coin', 'Text tools']) {
      await win.getByLabel(name + ' placement').selectOption('popup');
    }
    await settings.click();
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
