'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { finished } = require('node:stream/promises');

(async () => {
  const dir = process.argv[2];
  const expected = process.platform === 'win32' ? ['.exe'] : ['.AppImage', '.deb'];
  const names = fs.readdirSync(dir);
  const rows = ['| Package | Bytes | SHA-256 |', '| --- | ---: | --- |'];
  for (const suffix of expected) {
    const matches = names.filter(name => name.endsWith(suffix));
    if (matches.length !== 1) throw new Error('Expected exactly one package ending in ' + suffix);
    const file = path.join(dir, matches[0]);
    const stream = fs.createReadStream(file);
    const hash = createHash('sha256');
    stream.on('data', bytes => hash.update(bytes));
    await finished(stream);
    rows.push('| ' + matches[0] + ' | ' + fs.statSync(file).size + ' | `' + hash.digest('hex') + '` |');
  }
  const summary = rows.join('\n') + '\n';
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
