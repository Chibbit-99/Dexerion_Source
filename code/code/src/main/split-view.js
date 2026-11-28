'use strict';

// Native view geometry in the window's content pixels (DIPs), not page zoom.
// No stored ratio or drag surface for this first slice.
const DIVIDER = 6;
const MIN_PANE = 250;

function splitRects(area) {
  if (!area || area.height < 1 || area.width < 2 * MIN_PANE + DIVIDER) return null;
  const width = area.width - DIVIDER;
  const left = Math.floor(width / 2);
  return [
    { ...area, width: left },
    { ...area, x: area.x + left + DIVIDER, width: width - left },
  ];
}

function readyToSplit(tab) {
  if (!tab?.view || tab.sleeping || tab.lazy || tab.loading || tab.failure) return false;
  try {
    const wc = tab.view.webContents;
    return !wc.isDestroyed() && Boolean(wc.getURL());
  } catch { return false; }
}

module.exports = { splitRects, readyToSplit };
