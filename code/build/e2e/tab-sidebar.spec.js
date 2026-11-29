const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { sidebarSettings } = require('./sidebar-settings');
const fs = require('node:fs');

test('tab sidebar pins, saves settings, and cancels hover and collapse reliably', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { win } = run;
  const rail = win.locator('#tabstrip');
  const pin = win.locator('#rail-pin');
  const settings = sidebarSettings(run);
  const leave = () => rail.dispatchEvent('pointerleave', { pointerType: 'mouse' });
  const enter = () => rail.dispatchEvent('pointerenter', { pointerType: 'mouse' });
  try {
    await expect(rail).toHaveClass(/rail-collapsed/);
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await expect(rail).toHaveClass(/rail-open/);
    await settings.open();
    await settings.set('Sidebar mode', 'compact');
    await settings.set('Expanded width (px)', 240);
    await expect(win.locator('#sidebar-tool-dock')).toBeHidden();
    await expect(win.locator('#rail-tasks')).toBeHidden();
    await settings.close();
    await expect(rail).toHaveClass(/rail-collapsed/);
    await enter();
    await expect(rail).toHaveClass(/rail-collapsed/);

    await settings.open();
    await settings.set('Sidebar mode', 'auto');
    await settings.set('Open delay (ms)', 80);
    await settings.set('Close delay (ms)', 100);
    await settings.close();
    const omnibox = win.locator('#omnibox');
    await omnibox.hover();
    await omnibox.focus();
    await expect(omnibox).toBeFocused();
    await leave();
    await expect(rail).toHaveClass(/rail-collapsed/);
    await enter();
    await leave();
    await enter();
    await expect(rail).toHaveClass(/rail-open/);
    await expect.poll(() => rail.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBe(240);
    await expect.poll(() => win.evaluate(() => Number.parseInt(document.documentElement.style.getPropertyValue('--rail-w'), 10))).toBe(240);
    await leave();
    await expect(rail).toHaveClass(/rail-collapsed/);

    // Check saved preferences after reload, then drive fresh pointer input
    // from outside the rail. Hidden-by-default content alone is not a ready
    // signal: it can pass before the reloaded shell attaches the handlers.
    const reloadErrors = [];
    const remember = error => { if (reloadErrors.length < 8) reloadErrors.push(String(error?.message || error)); };
    const rememberConsole = message => {
      if (['error', 'warning'].includes(message.type()) && /sidebar|shell\.js|script/i.test(message.text())) remember(message.text());
    };
    win.on('pageerror', remember);
    win.on('console', rememberConsole);
    try {
      await win.reload({ waitUntil: 'load' });
      await expect.poll(() => win.evaluate(() => window.DexSidebarRailSettings?.read())).toEqual({
        railMode: 'auto', railWidth: 240, railHoverDelay: 80, railCloseDelay: 100, railAnimate: false,
      });
    } catch (error) {
      const state = await win.evaluate(() => ({
        bridge: Boolean(window.dexerion),
        railModule: Boolean(window.DexTabRail),
        toolsModule: Boolean(window.DexSidebarTools),
        localScripts: performance.getEntriesByType('resource').map(entry => entry.name.split('/').at(-1))
          .filter(name => /^(shell|tab-rail|sidebar-tools)\.js/.test(name)),
      })).catch(() => null);
      error.message += '\nShell reload diagnostics: ' + JSON.stringify({ state, reloadErrors });
      throw error;
    } finally {
      win.off('pageerror', remember);
      win.off('console', rememberConsole);
    }
    await expect(win.locator('#rail-tasks')).toBeHidden();
    await omnibox.hover();
    await omnibox.focus();
    await expect(omnibox).toBeFocused();
    await leave();
    await expect(rail).toHaveClass(/rail-collapsed/);
    await enter();
    await expect(rail).toHaveClass(/rail-open/);
    await expect.poll(() => rail.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBe(240);
  } finally {
    await run.app.close();
    fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  }
});

test('optional auto-expand animation runs only without reduced motion', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { win } = run;
  const rail = win.locator('#tabstrip');
  const settings = sidebarSettings(run);
  const moveOut = async () => {
    const omnibox = win.locator('#omnibox');
    await omnibox.hover();
    await omnibox.focus();
    await rail.dispatchEvent('pointerleave', { pointerType: 'mouse' });
    await expect(rail).toHaveClass(/rail-collapsed/);
  };
  try {
    await settings.open();
    expect(await settings.get('Animate auto-expand')).toBe(false);
    await settings.set('Open delay (ms)', 0);
    await settings.set('Close delay (ms)', 0);
    await settings.set('Animate auto-expand', true);
    await settings.close();
    await win.emulateMedia({ reducedMotion: 'no-preference' });
    await moveOut();
    const getAnimation = () => rail.evaluate(el => {
      el.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      return el.getAnimations().some(animation => animation.effect.getKeyframes().some(frame => frame.clipPath));
    });
    expect(await getAnimation()).toBe(true);
    await expect(rail).toHaveClass(/rail-open/);
    await moveOut();
    await win.emulateMedia({ reducedMotion: 'reduce' });
    expect(await getAnimation()).toBe(false);
    await expect(rail).toHaveClass(/rail-open/);
  } finally {
    await run.app.close();
    fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  }
});

test('group options stay inside the rail and leave Compact preference unchanged', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { app, win } = run;
  const rail = win.locator('#tabstrip');
  const settings = sidebarSettings(run);
  try {
    await settings.open();
    await settings.set('Sidebar mode', 'compact');
    await settings.close();
    await expect(rail).toHaveClass(/rail-collapsed/);
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html')).setContentSize(650, 440);
    });
    const grouped = await win.evaluate(async () => {
      const a = await window.dexerion.invoke('dex:new-tab', 'about:blank', false);
      const b = await window.dexerion.invoke('dex:new-tab', 'about:blank', false);
      return window.dexerion.invoke('dex:tab-group', a, b);
    });
    expect(grouped).toBe(true);
    const chip = rail.locator('.gchip').first();
    const options = rail.getByRole('group', { name: 'Tab group options' });
    const name = options.getByRole('textbox', { name: 'Group name' });
    const errors = [];
    win.on('pageerror', error => errors.push(String(error.message || error)));
    await chip.click({ button: 'right' });
    try {
      await expect(rail).toHaveClass(/rail-open/);
      await expect(name).toBeFocused();
    } catch (error) {
      error.message += '\nGroup editor runtime errors: ' + JSON.stringify(errors);
      throw error;
    }
    const [panel, side] = await Promise.all([options.boundingBox(), rail.boundingBox()]);
    expect(panel.x).toBeGreaterThanOrEqual(side.x);
    expect(panel.x + panel.width).toBeLessThanOrEqual(side.x + side.width);
    expect(panel.y + panel.height).toBeLessThanOrEqual(side.y + side.height);
    await name.fill('Discard this edit');
    await name.press('Escape');
    await expect(options).toBeHidden();
    await expect(rail).toHaveClass(/rail-collapsed/);
    await expect(chip).not.toContainText('Discard this edit');
    await chip.press('Shift+F10');
    await name.fill('Research');
    await name.press('Enter');
    await expect(chip).toContainText('Research');
    await expect(options).toBeHidden();
    await expect(rail).toHaveClass(/rail-collapsed/);
    expect(await win.evaluate(() => window.DexSidebarRailSettings.read().railMode)).toBe('compact');
  } finally {
    await run.app.close();
    fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  }
});
