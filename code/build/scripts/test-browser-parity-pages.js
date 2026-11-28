const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = path.resolve(__dirname, '../../code');
const flush = () => new Promise(resolve => setImmediate(resolve));

async function startPage(name, invoke) {
  const dom = new JSDOM(fs.readFileSync(path.join(source, 'src/renderer/pages', name), 'utf8'), {
    url: 'https://fixture.invalid/',
    runScripts: 'outside-only',
  });
  dom.window.dexerion = { invoke };
  for (const script of dom.window.document.querySelectorAll('script:not([src])')) dom.window.eval(script.textContent);
  await flush();
  return dom;
}

it('reading list displays a saved item, marks it read and filters unread items', async () => {
  const item = { id: 'one', url: 'https://example.com/', title: 'Alpine field notes', read: false };
  const dom = await startPage('reading.html', async (channel, action, id) => {
    assert.equal(channel, 'dex:reading-list');
    if (action === 'toggle') {
      assert.equal(id, item.id);
      item.read = !item.read;
    }
    return [{ ...item }];
  });
  try {
    const $ = id => dom.window.document.getElementById(id);
    assert.match($('list').textContent, /Alpine field notes/);
    dom.window.document.querySelector('[aria-label="Mark read: Alpine field notes"]').click();
    await flush();
    assert.match($('list').textContent, /Mark unread/);
    $('filter').value = 'unread';
    $('filter').dispatchEvent(new dom.window.Event('change'));
    assert.match($('list').textContent, /No pages/);
  } finally { dom.window.close(); }
});

it('privacy controls show stored settings and submit exact hostname exceptions', async () => {
  const defaults = { trackingMode: 'off', httpsOnly: false, trackingExceptions: [], httpsExceptions: [], blockedTrackers: 4 };
  let patch;
  const dom = await startPage('privacy.html', async (channel, input) => {
    assert.equal(channel, 'dex:privacy-settings');
    patch = input;
    return { ...defaults, ...input };
  });
  try {
    const $ = id => dom.window.document.getElementById(id);
    assert.equal($('controls').disabled, false);
    assert.match($('blocked').textContent, /^4 tracking requests/);
    $('tracking').value = 'strict';
    $('https').checked = true;
    $('https-exceptions').value = 'old.example.com\n\nlocalhost';
    $('privacy').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    assert.match($('status').textContent, /Privacy settings saved/);
    assert.equal(patch.trackingMode, 'strict');
    assert.equal(patch.httpsOnly, true);
    assert.deepEqual(Array.from(patch.httpsExceptions), ['old.example.com', 'localhost']);
  } finally { dom.window.close(); }
});

it('the vendored Readability extraction produces bounded article blocks', () => {
  const main = fs.readFileSync(path.join(source, 'src/main/browser.js'), 'utf8');
  const vendor = fs.readFileSync(path.join(source, 'assets/vendor/readability.js'), 'utf8');
  // Exercise the actual isolated-world program, not a test-only rewrite.
  const marker = 'const article = await wc.executeJavaScriptInIsolatedWorld(792, [{ code: `';
  const start = main.indexOf(marker);
  assert.notEqual(start, -1);
  const code = main.slice(start + marker.length).split('` }])')[0].replace('${readerScript}', () => vendor);
  const dom = new JSDOM('<title>Mountain field notes</title><main><article><h1>Mountain field notes</h1>' +
    '<p>Snowgum trees are a familiar sight on the alpine ridges. At the lake we watched the changing light and noted the tracks left in the snow.</p>' +
    '<p>The second snowgum stood by the walking trail, where we stopped to sketch the view and record the weather before heading home.</p></article></main>', {
      url: 'https://example.com/article',
      runScripts: 'outside-only',
    });
  try {
    const article = dom.window.eval(code);
    assert.equal(article.title, 'Mountain field notes');
    assert.ok(article.blocks.some(b => b.text.startsWith('Snowgum trees')));
  } finally { dom.window.close(); }
});
