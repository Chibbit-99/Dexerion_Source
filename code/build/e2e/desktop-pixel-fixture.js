'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const run = promisify(execFile);
const EDGE = 6, TOLERANCE = 24;

// Also gated to the throwaway loopback fixture and its actual foreground
// window. Never sample a user's desktop from a normal local test invocation.
async function compareDesktopPixel(app, url, cdpPixel, xFraction = 0.75) {
  if (!cdpPixel || cdpPixel[3] < 250) {
    return desktopPixelAllowed() ? { status: 'unavailable', reason: 'no opaque CDP sample' } : null;
  }
  const cdp = [cdpPixel[2], cdpPixel[1], cdpPixel[0]];
  const result = await compareSyntheticDesktopColor(app, url, cdp, xFraction);
  if (!result || !result.expected) return result;
  const { expected, ...rest } = result;
  return { ...rest, cdp: expected };
}

function desktopPixelAllowed() {
  return process.env.GITHUB_ACTIONS === 'true' && process.env.DEX_E2E_DESKTOP_PIXELS === '1';
}

async function compareSyntheticDesktopColor(app, url, expected, xFraction = 0.75) {
  if (!desktopPixelAllowed()) return null;
  let address;
  try { address = new URL(url); } catch {}
  if (address?.protocol !== 'http:' || address.hostname !== '127.0.0.1' || address.username || address.password) {
    return { status: 'unavailable', reason: 'non-fixture address' };
  }
  if (!Number.isFinite(xFraction) || xFraction <= 0 || xFraction >= 1) {
    return { status: 'unavailable', reason: 'invalid fixture crop fraction' };
  }
  if (!Array.isArray(expected) || expected.length !== 3 || expected.some(c => !Number.isInteger(c) || c < 0 || c > 255)) {
    return { status: 'unavailable', reason: 'invalid expected fixture color' };
  }
  try {
    const point = await app.evaluate(({ BrowserWindow, screen }, [url, edge, fraction]) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      if (!owner?.isVisible() || owner.isMinimized() || !owner.isFocused()) return null;
      const child = owner.contentView.children.find(v => v.webContents?.getURL() === url);
      if (!child?.getVisible()) return null;
      const content = owner.getContentBounds(), view = child.getBounds();
      if (view.width < 70 || view.height < 60) return null;
      // Keep the crop well inside the fixture, away from its top-left text.
      const dx = Math.floor(view.width * fraction), dy = Math.floor(view.height * 0.6);
      const localX = view.x + dx, localY = view.y + dy;
      if (dx < 1 || dy < 1 || dx + edge >= view.width || dy + edge >= view.height ||
          localX < 0 || localY < 0 || localX + edge > content.width || localY + edge > content.height) return null;
      const point = { x: content.x + localX, y: content.y + localY };
      const displays = screen.getAllDisplays();
      if (displays.length !== 1) return null;
      const display = displays[0];
      const { x, y, width, height } = display.bounds;
      if (point.x < x || point.y < y || point.x + edge > x + width || point.y + edge > y + height) return null;
      if (process.platform === 'win32') return screen.dipToScreenPoint(point);
      if (process.platform === 'linux' && display.scaleFactor === 1) return point;
      return null;
    }, [url, EDGE, xFraction]);
    if (!point || !Number.isInteger(point.x) || !Number.isInteger(point.y)) {
      return { status: 'unavailable', reason: 'foreground fixture crop does not fit one supported display' };
    }
    let executable, args;
    if (process.platform === 'win32') {
      executable = 'powershell.exe';
      args = ['-NoProfile', '-NonInteractive', '-File', path.join(__dirname, 'fixtures/read-windows-crop.ps1'),
        '-X', String(point.x), '-Y', String(point.y)];
    } else if (process.platform === 'linux' && process.env.DISPLAY) {
      executable = 'python3';
      args = [path.join(__dirname, 'fixtures/read-x11-crop.py'), String(point.x), String(point.y)];
    } else {
      return { status: 'unavailable', reason: 'no supported desktop sampler' };
    }
    const { stdout } = await run(executable, args, { timeout: 6000, maxBuffer: 4096, windowsHide: true });
    const crop = JSON.parse(stdout);
    if (!Array.isArray(crop) || crop.length !== EDGE * EDGE ||
        crop.some(p => !Array.isArray(p) || p.length !== 3 || p.some(c => !Number.isInteger(c) || c < 0 || c > 255))) {
      return { status: 'unavailable', reason: 'desktop sampler returned malformed data' };
    }
    // Log only numerical evidence (no image) and distinguish a mismatched
    // composite from a runner without usable screen capture permissions.
    const desktop = expected.map((_, i) => crop.map(p => p[i]).sort((a, b) => a - b)[crop.length >> 1]);
    const matchingPixels = crop.filter(p => p.every((c, i) => Math.abs(c - expected[i]) <= TOLERANCE)).length;
    return { status: matchingPixels >= 32 ? 'matched' : 'mismatch', expected, desktop, matchingPixels, pixels: crop.length };
  } catch (error) {
    return { status: 'unavailable', reason: error.killed ? 'desktop sampler timed out' :
      String(error.stderr || error.message || '').trim().split(/\r?\n/).find(s => s.trim())?.slice(0, 160) || 'desktop sampler failed' };
  }
}

module.exports = { compareDesktopPixel, compareSyntheticDesktopColor };
