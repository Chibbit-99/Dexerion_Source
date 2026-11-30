'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
require('./test-lucide-shell.cjs');

const devOnly = ['lucide', 'motion', 'open-props', 'framer-motion', 'motion-dom', 'motion-utils', 'tslib'];
const pkg = require('../package.json');
const lock = require('../package-lock.json');

test('front-end tooling stays dev-only and the ZIP runtime remains production', () => {
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies);
  assert.deepEqual(lock.packages[''].devDependencies, pkg.devDependencies);
  assert(pkg.dependencies['adm-zip']);
  assert.equal(Boolean(lock.packages['node_modules/adm-zip'].dev), false);
  for (const name of devOnly) {
    assert(!pkg.dependencies[name], name + ' must not be listed as a runtime dependency');
    assert.equal(lock.packages['node_modules/' + name]?.dev, true, name);
  }
});

const archive = process.env.DEX_RUNTIME_DEPS_ASAR;
test('packaged app omits frontend npm copies and retains ZIP plus vendored frontend assets',
  { skip: !archive }, () => {
    const asar = require('@electron/asar');
    const path = require('node:path');
    const names = asar.listPackage(archive).map(name => name.replaceAll('\\', '/'));
    const seen = new Set(names);
    assert(seen.has('/node_modules/adm-zip/package.json'), 'Missing the ZIP runtime');
    for (const name of devOnly) {
      assert(!names.some(entry => entry.endsWith('/node_modules/' + name) ||
        entry.includes('/node_modules/' + name + '/')), 'Unexpected packaged development dependency: ' + name);
    }
    const shell = asar.extractFile(archive, path.join('src', 'renderer', 'shell.html')).toString('utf8');
    assert.match(shell, /src="[^"]*assets\/vendor\/lucide-shell\.js"/);
    assert(!seen.has('/assets/vendor/lucide.min.js'), 'Full Lucide registry should not ship');
    for (const asset of ['lucide-shell.js', 'motion.js', 'open-props.min.css']) {
      assert(seen.has('/assets/vendor/' + asset), 'Missing vendored asset: ' + asset);
    }
    const iconPath = path.join('assets', 'vendor', 'lucide-shell.js');
    const expectedIcons = require('node:fs').readFileSync(path.join(__dirname, '..', '..', 'code', iconPath));
    assert.deepEqual(asar.extractFile(archive, iconPath), expectedIcons, 'Packaged shell icon bytes differ from source');
  });

test('ZIP import and export helpers work with the module shipped inside the app',
  { skip: !archive }, () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const os = require('node:os');
    const asar = require('@electron/asar');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-zip-package-'));
    try {
      // Keep the original module resolution layout but extract only the two
      // package trees needed for this fixture. No desktop, profile or provider.
      const files = asar.listPackage(archive).map(name => name.replaceAll('\\', '/'))
        .filter(name => /^\/(?:src\/main|node_modules\/adm-zip)\/.+\.(?:js|json)$/.test(name));
      for (const name of files) {
        const relative = path.join(...name.slice(1).split('/'));
        const local = path.join(root, relative);
        fs.mkdirSync(path.dirname(local), { recursive: true });
        fs.writeFileSync(local, asar.extractFile(archive, relative));
      }
      const Zip = require(path.join(root, 'node_modules/adm-zip'));
      const { extractZipSafely } = require(path.join(root, 'src/main/safe-unzip.js'));
      const { artifactZip } = require(path.join(root, 'src/main/ai-artifact-zip.js'));
      const sample = new Zip();
      const manifest = { manifest_version: 3, name: 'Test extension', version: '1.0.0' };
      sample.addFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
      const file = path.join(root, 'extension.zip');
      sample.writeZip(file);
      const dest = path.join(root, 'extracted');
      extractZipSafely(Zip, file, dest);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'))), manifest);
      const output = artifactZip({
        kind: 'site', title: 'Zip fixture',
        html: '<!doctype html><html><head><title>Fixture</title></head><body><p>ZIP fixture</p></body></html>',
      });
      assert.equal(output.ok, true);
      assert.match(new Zip(output.buffer).readAsText('zip-fixture/index.html'), /ZIP fixture/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
    }
  });
