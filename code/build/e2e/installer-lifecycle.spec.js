'use strict';

const { test, expect, _electron } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const stage = process.env.DEX_LIFECYCLE_STAGE;
const version = process.env.DEX_LIFECYCLE_VERSION;
const entry = process.env.DEX_LIFECYCLE_EXECUTABLE;
const profile = process.env.DEX_LIFECYCLE_PROFILE;
const home = process.env.DEX_LIFECYCLE_APPDATA;
const preferences = {
  theme: 'light',
  accent: '#28516a',
  showBookmarksBar: false,
  restoreSession: true,
  welcomeDaily: false,
};
const bookmark = {
  title: 'Retained preview fixture',
  url: 'http://127.0.0.1:1/retained-preview-bookmark',
  favicon: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVQImWNgAAAAAgAB8pG4NQAAAABJRU5ErkJggg==',
};
const workspace = 'Upgrade fixture workspace';
const normalize = value => process.platform === 'win32' ? path.normalize(value).toLowerCase() : path.normalize(value);

test('installed version and disposable default profile survive the expected lifecycle stage', async () => {
  test.skip(!stage, 'Run only as part of the disposable installer lifecycle workflow');
  expect(process.env.GITHUB_ACTIONS).toBe('true');
  expect(['preview', 'upgraded', 'reinstalled']).toContain(stage);
  for (const value of [entry, home, profile]) expect(path.isAbsolute(value)).toBe(true);
  expect(normalize(profile)).toBe(normalize(path.join(home, 'Dexerion')));
  if (stage === 'preview') expect(fs.existsSync(profile), 'Do not open or modify any existing profile').toBe(false);
  else expect(fs.existsSync(path.join(profile, 'settings.json')), 'Installer must not remove the previous settings file').toBe(true);
  expect(fs.existsSync(entry)).toBe(true);

  // No --user-data-dir: use the same default location as the packaged app and
  // its uninstaller would use. The Windows job asserts a fresh hosted profile;
  // the Linux job gives Electron a temporary HOME and XDG_CONFIG_HOME.
  const run = await _electron.launch({
    executablePath: entry,
    cwd: path.dirname(entry),
    args: ['--gpu=off'],
    timeout: 120000,
  });
  try {
    const actual = await run.evaluate(({ app }) => ({
      name: app.getName(), packaged: app.isPackaged, version: app.getVersion(), executable: process.execPath,
      userData: app.getPath('userData'), appData: app.getPath('appData'),
    }));
    expect(actual).toMatchObject({ name: 'Dexerion', packaged: true, version });
    expect(normalize(actual.appData)).toBe(normalize(home));
    expect(normalize(actual.userData)).toBe(normalize(profile));
    const target = fs.realpathSync(entry);
    // Linux may launch the adjacent native binary through the installed
    // wrapper. No unpacked build or source-run executable is accepted.
    expect([normalize(target), normalize(path.join(path.dirname(target), 'dexerion-bin'))])
      .toContain(normalize(actual.executable));

    const win = await run.firstWindow({ timeout: 120000 });
    const invoke = (channel, ...args) =>
      win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
    const state = () => invoke('dex:get-state');
    await expect.poll(async () => Boolean((await state()).active)).toBe(true);

    if (stage === 'preview') {
      expect(version).toBe('1.0.0-preview.1');
      expect((await state()).workspaces).toBeUndefined();
      expect(await invoke('dex:is-bookmarked', bookmark.url)).toBe(false);
      expect(await invoke('dex:bookmark-add', bookmark)).toBe(true);
      expect(await invoke('dex:settings-save', preferences)).toMatchObject(preferences);
    }
    expect(await invoke('dex:settings')).toMatchObject(preferences);
    await expect(win.locator('html')).toHaveAttribute('data-theme', preferences.theme);
    await expect.poll(() => win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()))
      .toBe(preferences.accent);
    expect(await invoke('dex:is-bookmarked', bookmark.url)).toBe(true);
    const roots = (await state()).bookmarks.roots;
    expect(Object.values(roots).flat().filter(b => b.url === bookmark.url)).toEqual([expect.objectContaining(bookmark)]);

    if (stage === 'upgraded') {
      const tourUrl = 'dexerion://onboarding';
      const hasTour = async () => (await state()).tabs.some(tab => tab.url === tourUrl);
      if (await hasTour()) {
        const tour = script => run.evaluate(({ webContents }, [url, expression]) => {
          const wc = webContents.getAllWebContents().find(w => w.getURL() === url);
          return wc ? wc.executeJavaScript(expression) : null;
        }, [tourUrl, script]);
        await expect.poll(() => tour('Boolean(document.querySelector("#tour-skip")?.onclick)')).toBe(true);
        await tour('document.querySelector("#tour-skip").click()');
        await expect.poll(hasTour).toBe(false);
      }
      await win.getByRole('button', { name: 'Workspaces', exact: true }).click();
      const picker = win.getByRole('dialog', { name: 'Workspaces' });
      await expect(picker).toBeVisible();
      await picker.getByRole('textbox', { name: 'New workspace' }).fill(workspace);
      await picker.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(picker).toBeHidden();
    }
    if (stage !== 'preview') {
      await expect(win.locator('#workspace-btn')).toHaveAttribute('title', 'Workspaces: ' + workspace);
      const s = await state();
      expect(s.workspaces.find(w => w.id === s.activeWorkspace)?.name).toBe(workspace);
    }
    console.log(stage + ': packaged ' + version + ' at the expected installed path, profile verified.');
  } finally {
    await run.close();
  }
  expect(fs.existsSync(path.join(profile, 'settings.json'))).toBe(true);
});
