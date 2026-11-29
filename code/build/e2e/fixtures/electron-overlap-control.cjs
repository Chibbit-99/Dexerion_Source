'use strict';

const { app, BaseWindow, WebContentsView } = require('electron');
const expected = process.argv.at(-1);
const expectedVersion = expected === 'fixed' ? '44.11.6' : '44.4.5';
if (!['fixed', 'baseline'].includes(expected) || process.versions.electron !== expectedVersion) {
  throw new Error('Expected the pinned A/B engine and an explicit comparison role');
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const timeout = setTimeout(() => app.exit(2), 25_000);
let win, rear, front;
async function visibility(view) {
  return view.webContents.executeJavaScript('document.visibilityState');
}
async function waitForVisible(view) {
  for (let i = 0; i < 60; i++) {
    if (await visibility(view) === 'visible') return;
    await pause(50);
  }
  throw new Error('The positive-control foreground view never became visible');
}
async function main() {
  win = new BaseWindow({ width: 420, height: 340, show: true });
  rear = new WebContentsView({ webPreferences: { sandbox: true } });
  front = new WebContentsView({ webPreferences: { sandbox: true } });
  const bounds = { x: 0, y: 0, width: 400, height: 300 };
  for (const view of [rear, front]) view.setBounds(bounds);
  win.contentView.addChildView(rear);
  win.contentView.addChildView(front);
  await Promise.all([rear.webContents.loadURL('data:text/html,<body style="background:blue">Blue'),
    front.webContents.loadURL('data:text/html,<body style="background:green">Green')]);
  win.focus();
  await waitForVisible(front);
  win.contentView.removeChildView(front);
  await waitForVisible(rear);
  win.contentView.addChildView(front);
  // Give the native compositor a bounded opportunity to settle; avoid CDP frame capture.
  if (expected === 'fixed') await waitForVisible(front);
  else await pause(1200);
  const observed = { electron: process.versions.electron, front: await visibility(front), rear: await visibility(rear) };
  console.log('[overlap-control]', JSON.stringify(observed));
  if (expected === 'fixed' && observed.front !== 'visible') throw new Error('Fixed engine left the reattached view hidden');
  // Report the baseline outcome; do not force a reproduced outcome on an unsupported compositor.
}
app.whenReady().then(main).then(() => {
  for (const view of [front, rear]) if (!view.webContents.isDestroyed()) view.webContents.close();
  win.close();
  clearTimeout(timeout);
  app.exit(0);
}).catch(error => {
  clearTimeout(timeout);
  console.error(error);
  app.exit(1);
});
