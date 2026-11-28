'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const release = 'https://github.com/Chibbit-99/Dexerion_Source/releases/download/v1.0.0-preview.1';
const manifest = 'SHA256SUMS.txt';
const manifestDigest = 'fe648ed1f954899d4de35e634ab96fa5718bb80d4fc390e09349d5e2fe7149ca';
// GitHub's published digest for the checksums file above, plus those shown
// alongside these exact, original binaries on the same release's Assets list.
const platforms = {
  win: ['Main_Exe_Dexerion.exe', '005861272eb5be0366e48c37381a89a536ea2945e36f36e3dfe648e388739125'],
  linux: ['Dexerion-1.0.0-preview.1-amd64.deb', '628004b7702e670a3c01d80a2660eca1367095099f773e4d9bbf1eb3223cecb2'],
};

async function verify(file, digest) {
  const hash = crypto.createHash('sha256');
  const handle = await fs.open(file, 'r');
  for await (const chunk of handle.createReadStream()) hash.update(chunk);
  assert.equal(hash.digest('hex'), digest, 'Unexpected SHA256 for ' + path.basename(file));
}

function download(output, file) {
  const dest = path.join(output, file);
  const status = spawnSync('curl', ['--fail', '--silent', '--show-error', '--location',
    '--proto', '=https', '--proto-redir', '=https', '--retry', '3', '--connect-timeout', '25',
    '--max-time', '240', '--output', dest, release + '/' + file], { stdio: 'inherit' });
  if (status.error) throw status.error;
  if (status.status !== 0) throw new Error('Download failed for ' + file + ': ' + status.status);
  return dest;
}

async function main() {
  const platform = process.argv[2];
  assert.ok(Object.hasOwn(platforms, platform), 'Select win or linux');
  const [name, digest] = platforms[platform];
  const output = process.argv[3];
  assert.ok(output, 'Choose a disposable download directory');
  await fs.mkdir(output, { recursive: true });
  const checksumFile = download(output, manifest);
  await verify(checksumFile, manifestDigest);
  const manifestText = await fs.readFile(checksumFile, 'utf8');
  const found = manifestText.split(/\r?\n/).map(line => /^([0-9a-f]{64}) [ *](.+)$/.exec(line))
    .filter(row => row?.[2] === name).map(row => row[1]);
  assert.deepEqual(found, [digest], 'Unexpected published manifest entry for ' + name);
  await verify(download(output, name), digest);
  console.log('Verified original ' + name + ' against the pinned release and its SHA256SUMS.txt.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
