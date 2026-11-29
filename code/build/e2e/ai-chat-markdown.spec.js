'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchDexerion } = require('./app');
const { startAiMock } = require('./ai-mock');

test('Dexi exports the current in-profile transcript only after a native file choice', async () => {
  test.skip(Boolean(process.env.DEX_E2E_PACKAGED_EXECUTABLE), 'Source fixture redirects any assistant status traffic to a loopback mock.');
  const mock = await startAiMock();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dexerion-transcript-'));
  const file = path.join(dir, 'chosen.txt.md');
  const canceled = path.join(dir, 'canceled.md');
  const stale = path.join(dir, 'stale.md');
  const invoke = (win, name, ...args) =>
    win.evaluate(([name, args]) => window.dexerion.invoke(name, ...args), [name, args]);
  let run;
  try {
    run = await launchDexerion({ aiBase: mock.url, attempts: 1 });
    const { win, app } = run;
    const chat = await invoke(win, 'dex:ai-chat-create', {});
    await invoke(win, 'dex:ai-chat-append', { id: chat.id, message: { role: 'user', text: 'Question: how is this stored?',
      context: { kind: 'selection', label: 'Private', text: 'CONTEXT_MUST_NOT_EXPORT' } } });
    await invoke(win, 'dex:ai-chat-append', { id: chat.id, message: { role: 'model', text: 'Answer: locally.\n<img src="https://example.invalid/beacon">',
      thinking: 'THINKING_MUST_NOT_EXPORT' } });
    await invoke(win, 'dex:ai-chat-rename', { id: chat.id, title: 'Notes / Demo' });
    await win.locator('#ai-btn').click();
    await expect(win.locator('#ai-taskbar-title')).toHaveText('Notes / Demo');
    const more = win.getByRole('button', { name: 'More assistant tools' });
    const save = win.getByRole('menuitem', { name: 'Save chat as Markdown…' });

    async function choose(target, cancel) {
      await app.evaluate(({ dialog }, [filePath, canceled]) => {
        globalThis.lastTranscriptDialog = null;
        dialog.showSaveDialog = async (_win, options) => {
          globalThis.lastTranscriptDialog = options;
          return { canceled, filePath };
        };
      }, [target, cancel]);
      await more.click();
      await expect(save).toBeEnabled();
      await save.click();
      await expect.poll(() => app.evaluate(() => globalThis.lastTranscriptDialog)).toMatchObject({
        title: 'Save chat as Markdown', defaultPath: 'Dexerion chat - Notes Demo.md',
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
    }

    await choose(canceled, true);
    expect(fs.existsSync(canceled)).toBe(false);
    await choose(file, false);
    await expect(win.locator('#ai-hint')).toHaveText('Chat saved as Markdown.');
    expect(fs.readFileSync(file, 'utf8')).toBe('# Dexerion chat\n\n## You\n\n    Question: how is this stored?\n\n## Dexi\n\n    Answer: locally.\n    <img src="https://example.invalid/beacon">\n');
    expect(mock.requests).toEqual([]);

    // If the chosen chat disappears during the native modal, do not write
    // the old private transcript even though the path was selected.
    await app.evaluate(({ dialog }, filePath) => {
      globalThis.releaseTranscriptDialog = null;
      dialog.showSaveDialog = () => new Promise(resolve => {
        globalThis.releaseTranscriptDialog = () => resolve({ canceled: false, filePath });
      });
    }, stale);
    const pending = invoke(win, 'dex:ai-chat-export-markdown', chat.id);
    await expect.poll(() => app.evaluate(() => typeof globalThis.releaseTranscriptDialog)).toBe('function');
    await invoke(win, 'dex:ai-chat-clear', chat.id);
    await app.evaluate(() => globalThis.releaseTranscriptDialog());
    expect(await pending).toMatchObject({ ok: false, error: /chat changed/i });
    expect(fs.existsSync(stale)).toBe(false);

    const account = await invoke(win, 'dex:account-create', { name: 'Separate export profile' });
    const child = app.waitForEvent('window');
    await invoke(win, 'dex:account-switch', account.id);
    const other = await child;
    await other.waitForLoadState('domcontentloaded');
    await expect.poll(async () => (await invoke(other, 'dex:get-state')).account.id).toBe(account.id);
    await invoke(other, 'dex:ai-open');
    expect(await invoke(other, 'dex:ai-chat-export-markdown', chat.id)).toMatchObject({
      ok: false, error: 'Chat not found in this profile.',
    });
    expect(mock.requests).toEqual([]);
  } finally {
    try {
      if (run) await run.app.close();
    } finally {
      if (run) fs.rmSync(run.profile, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
      fs.rmSync(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
      await mock.close();
    }
  }
});
