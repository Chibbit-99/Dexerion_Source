const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const fs = require('node:fs');

test('tab sidebar pins, saves settings, and cancels hover and collapse reliably', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { win } = run;
  const rail = win.locator('#tabstrip');
  const pin = win.locator('#rail-pin');
  const settings = win.locator('#rail-settings-btn');
  const mode = win.getByLabel('Sidebar mode');
  const leave = () => rail.dispatchEvent('pointerleave', { pointerType: 'mouse' });
  const enter = () => rail.dispatchEvent('pointerenter', { pointerType: 'mouse' });
  try {
    await expect(rail).toHaveClass(/rail-collapsed/);
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await expect(rail).toHaveClass(/rail-open/);
    await settings.click();
    await mode.selectOption('compact');
    await win.getByLabel('Expanded width (px)').fill('240');
    await win.getByLabel('Expanded width (px)').press('Tab');
    await expect(win.locator('#sidebar-tool-dock')).toBeHidden();
    await expect(win.locator('#rail-tasks')).toBeHidden();
    await settings.click();
    await expect(rail).toHaveClass(/rail-collapsed/);
    await enter();
    await expect(rail).toHaveClass(/rail-collapsed/);

    await pin.click();
    await settings.click();
    await mode.selectOption('auto');
    await win.getByLabel('Open delay (ms)').fill('80');
    await win.getByLabel('Open delay (ms)').press('Tab');
    await win.getByLabel('Close delay (ms)').fill('100');
    await win.getByLabel('Close delay (ms)').press('Tab');
    await settings.click();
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
    await win.reload({ waitUntil: 'load' });
    await expect(win.getByLabel('Sidebar mode')).toHaveValue('auto');
    await expect(win.getByLabel('Expanded width (px)')).toHaveValue('240');
    await expect(win.getByLabel('Open delay (ms)')).toHaveValue('80');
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
