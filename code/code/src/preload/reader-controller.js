'use strict';

const { readerAppearance } = require('../main/reader-appearance');

function installReaderController(win, ipc) {
  const doc = win.document;
  const host = doc.documentElement;
  const form = doc.getElementById('reader-appearance');
  const feedback = doc.getElementById('reader-feedback');
  if (!form || !feedback || !host) return;
  const keys = ['theme', 'size', 'spacing', 'width'];
  const controls = Object.fromEntries(keys.map(k => [k, doc.getElementById('reader-' + k)]));
  if (keys.some(k => !controls[k])) return;

  let current, sequence = 0;
  function paint(prefs) {
    const display = readerAppearance(prefs);
    for (const k of keys) {
      host.setAttribute('data-reader-' + k, display[k]);
      controls[k].value = display[k];
    }
    host.dataset.readerPalette = prefs?.palette === 'dark' ? 'dark' : 'light';
    current = { ...display, palette: host.dataset.readerPalette };
  }

  paint({
    theme: host.dataset.readerTheme, size: host.dataset.readerSize,
    spacing: host.dataset.readerSpacing, width: host.dataset.readerWidth, palette: host.dataset.readerPalette,
  });
  form.disabled = false;
  ipc.on('dex:reader-appearance-changed', (_event, prefs) => { paint(prefs); });
  for (const key of keys) {
    controls[key].addEventListener('change', async () => {
      const request = ++sequence;
      feedback.textContent = '';
      try {
        const saved = await ipc.invoke('dex:reader-appearance-save', { [key]: controls[key].value });
        if (request === sequence) paint(saved);
      } catch {
        if (request === sequence) {
          paint(current);
          feedback.textContent = 'Could not save the reading appearance.';
        }
      }
    });
  }
}

module.exports = { installReaderController };
