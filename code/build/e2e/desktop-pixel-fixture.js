'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const run = promisify(execFile);
const EDGE = 6, TOLERANCE = 24;

// Also gated to the throwaway loopback fixture and its actual foreground
// window. Never sample a user's desktop from a normal local test invocation.
async function compareDesktopPixel(app, url, cdpPixel, xFraction = 0.75) {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.DEX_E2E_DESKTOP_PIXELS !== '1') return null;
  if (new URL(url).hostname !== '127.0.0.1') return { status: 'unavailable', reason: 'non-fixture address' };
  if (!cdpPixel || cdpPixel[3] < 250) return { status: 'unavailable', reason: 'no opaque CDP sample' };
  try {
    const point = await app.evaluate(({ BrowserWindow, screen }, [url, edge, fraction]) => {
      const owner = BrowserWindow.getFocusedWindow();
      if (!owner?.isVisible() || owner.isMinimized() || !owner.isFocused() ||
          !owner.webContents.getURL().includes('/shell.html')) {
        return { reason: 'no focused visible browser shell' };
      }
      const child = owner.contentView.children.find(v => v.getVisible() && v.webContents?.getURL() === url);
      if (!child) return { reason: 'focused shell has no matching visible fixture child' };
      const content = owner.getContentBounds(), view = child.getBounds();
      if (view.width < 70 || view.height < 60) return { reason: 'fixture child is too small to sample' };
      // Same solid-color HTML background as the independent CDP clip.
      // Keep the screen crop well inside the fixture, away from default H1.
      const point = {
        x: content.x + view.x + Math.floor(view.width * fraction),
        y: content.y + view.y + Math.floor(view.height * 0.6),
      };
      const displays = screen.getAllDisplays();
      if (displays.length !== 1) return { reason: 'expected a single test display' };
      const display = displays[0];
      const { x, y, width, height } = display.bounds;
      if (point.x < x || point.y < y || point.x + edge > x + width || point.y + edge > y + height) {
        return { reason: 'fixture crop is outside the test display' };
      }
      if (process.platform === 'win32') return screen.dipToScreenPoint(point);
      if (process.platform === 'linux' && display.scaleFactor === 1) return point;
      return { reason: 'unsupported platform or test display scaling' };
    }, [url, EDGE, xFraction]);
    if (!point || !Number.isInteger(point.x) || !Number.isInteger(point.y)) {
      return { status: 'unavailable', reason: point?.reason || 'invalid fixture crop coordinates' };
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
    const cdp = [cdpPixel[2], cdpPixel[1], cdpPixel[0]]; // NativeImage bitmap is BGRA.
    // Log only numerical evidence (no image) and distinguish a mismatched
    // composite from a runner without usable screen capture permissions.
    const desktop = cdp.map((_, i) => crop.map(p => p[i]).sort((a, b) => a - b)[crop.length >> 1]);
    const matchingPixels = crop.filter(p => p.every((c, i) => Math.abs(c - cdp[i]) <= TOLERANCE)).length;
    return { status: matchingPixels >= 32 ? 'matched' : 'mismatch', cdp, desktop, matchingPixels, pixels: crop.length };
  } catch (error) {
    return { status: 'unavailable', reason: error.killed ? 'desktop sampler timed out' :
      String(error.stderr || error.message || '').trim().split(/\r?\n/).find(s => s.trim())?.slice(0, 160) || 'desktop sampler failed' };
  }
}

module.exports = { compareDesktopPixel };
