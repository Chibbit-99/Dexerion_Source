'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = JSON.parse(fs.readFileSync('electron-builder.json', 'utf8'));
const repository = process.env.GITHUB_REPOSITORY;
if (!repository || !process.env.RELEASE_VERSION) throw new Error('Missing packaging repository or version');
const owner = repository.split('/')[0];
// Override the machine-specific output path without editing tracked files.
config.directories = { ...config.directories, output: 'dist' };
config.extraMetadata = {
  ...config.extraMetadata,
  version: process.env.RELEASE_VERSION,
  homepage: `https://github.com/${repository}`,
  author: { name: owner, email: `${owner}@users.noreply.github.com` },
  license: 'UNLICENSED',
};
config.linux = {
  target: ['AppImage', 'deb'],
  artifactName: 'Dexerion-${version}-${arch}.${ext}',
  icon: '../code/assets/logo.png',
  category: 'Network',
  mimeTypes: ['text/html', 'x-scheme-handler/http', 'x-scheme-handler/https'],
  maintainer: `${owner} <${owner}@users.noreply.github.com>`,
  executableName: 'dexerion',
  desktop: { entry: { StartupWMClass: 'Dexerion' } },
};
if (process.platform === 'linux') {
  config.afterPack = path.resolve('../../.github/packaging/after-pack.cjs');
}
// Keep the existing Windows NSIS configuration, branding and filename.
fs.writeFileSync('electron-builder.ci.json', JSON.stringify(config, null, 2));
