const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const { launchDexerion } = require('./app');
const { clickOption, optionsEval } = require('./options-menu-fixture');

function soundFixture() {
  const samples = 8000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(samples, 24); wav.writeUInt32LE(samples * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let n = 0; n < samples; n++) wav.writeInt16LE(Math.round(160 * Math.sin(n * Math.PI * 2 * 440 / samples)), 44 + n * 2);
  return wav;
}

test('Autoplay follows the committed hostname even in a reused tab and preserves deliberate playback', async () => {
  const tone = soundFixture();
  const fixture = http.createServer((req, res) => {
    req.resume();
    if (req.url === '/tone.wav') {
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': tone.length });
      return res.end(tone);
    }
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: 'http://127.0.0.1:' + fixture.address().port + '/after-redirect' });
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Autoplay fixture</title>' +
      '<audio id="automatic" autoplay loop src="/tone.wav"></audio>' +
      '<audio id="scripted" loop src="/tone.wav"></audio>' +
      '<button style="width:200px;height:80px" id="play">Play</button>' +
      '<script>const tone=document.querySelector("#scripted");' +
      'function play(){return tone.play().then(()=>document.body.dataset.outcome="playing",err=>document.body.dataset.outcome=err.name)}' +
      'document.querySelector("#play").onclick=play;play();</script>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const numbered = 'http://127.0.0.1:' + fixture.address().port;
  const named = 'http://localhost:' + fixture.address().port;
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
    const pageEval = (url, code) => app.evaluate(({ webContents }, [url, code]) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === url);
      return wc ? wc.executeJavaScript(code) : null;
    }, [url, code]);
    const playerState = url => pageEval(url, '[document.body.dataset.outcome,[...document.querySelectorAll("audio")].map(a=>a.paused)]');

    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    const playerId = await invoke('dex:new-tab', numbered + '/initial', false);
    await expect.poll(() => playerState(numbered + '/initial')).toEqual(['playing', [false, false]]);
    await win.locator('#menu-btn').click();
    await expect.poll(() => optionsEval(app, 'Boolean(document.querySelector("[data-m=site-autoplay]"))')).toBe(true);
    expect(await clickOption(app, 'site-autoplay')).toBe(true);
    const privacy = 'dexerion://privacy?autoplayHost=127.0.0.1#autoplay';
    await expect.poll(() => pageEval(privacy, 'document.querySelector("#autoplay-site-host").textContent')).toBe('127.0.0.1');
    await expect.poll(() => pageEval(privacy, 'document.querySelector("#controls").disabled')).toBe(false);
    const saved = 'document.querySelector("#status").textContent';
    async function setPolicy(global, allowList = '', blockList = '') {
      await pageEval(privacy, `document.querySelector("#autoplay-default").value=${JSON.stringify(global)};
        document.querySelector("#autoplay-allowed").value=${JSON.stringify(allowList)};
        document.querySelector("#autoplay-blocked").value=${JSON.stringify(blockList)};
        document.querySelector("#privacy").requestSubmit()`);
      await expect.poll(() => pageEval(privacy, saved)).toContain('Privacy settings saved');
    }
    async function navigate(input, committed, expected) {
      await invoke('dex:activate-tab', playerId);
      await invoke('dex:navigate', playerId, input);
      await expect.poll(() => playerState(committed)).toEqual(expected);
    }

    // Save a site-only rule through the prefilled control, and redirect from
    // an allowed hostname into that blocked host without replacing the tab.
    await pageEval(privacy, 'const s=document.querySelector("#autoplay-site-rule");s.value="block";s.dispatchEvent(new Event("change"));document.querySelector("#privacy").requestSubmit()');
    await expect.poll(() => pageEval(privacy, saved)).toContain('Privacy settings saved');
    await navigate(named + '/redirect', numbered + '/after-redirect', ['NotAllowedError', [true, true]]);
    expect(await pageEval(numbered + '/after-redirect', 'window.dexerion.invoke("dex:privacy-settings").then(()=>false,()=>true)')).toBe(true);
    await expect.poll(() => pageEval(numbered + '/after-redirect', "tone.muted=true;tone.play().then(()=>{tone.muted=false;return tone.paused})")).toBe(true);

    await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find(item => item.getURL() === url);
      wc.focus();
      wc.sendInputEvent({ type: 'mouseDown', x: 20, y: 20, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: 20, y: 20, button: 'left', clickCount: 1 });
    }, numbered + '/after-redirect');
    await expect.poll(() => pageEval(numbered + '/after-redirect', '[document.body.dataset.outcome,tone.paused,navigator.userActivation.hasBeenActive]')).toEqual(['playing', false, true]);
    await navigate(named + '/other-host', named + '/other-host', ['playing', [false, false]]);

    // Reuse the privacy page and the original player: a global block can
    // instead allow an exact host through. A similar but different hostname
    // must still be held.
    const privacyId = (await invoke('dex:get-state')).tabs.find(t => t.url === privacy).id;
    await invoke('dex:activate-tab', privacyId);
    await setPolicy('block', '127.0.0.1');
    await navigate(numbered + '/exception', numbered + '/exception', ['playing', [false, false]]);
    await navigate(named + '/global', named + '/global', ['NotAllowedError', [true, true]]);
    await invoke('dex:activate-tab', privacyId);
    await setPolicy('allow');
    await navigate(named + '/reset', named + '/reset', ['playing', [false, false]]);
  } finally {
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    await new Promise(resolve => fixture.close(resolve));
  }
});
