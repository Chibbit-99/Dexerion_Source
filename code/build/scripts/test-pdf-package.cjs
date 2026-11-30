'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { FileMatcher } = require('app-builder-lib/out/fileMatcher');

const APP = path.resolve(__dirname, '../../code');
const config = require('../electron-builder.json');
const mapping = config.files.find(rule => rule.from === '../code' && rule.to === '.');
const matcher = new FileMatcher(APP, APP, value => value, mapping.filter).createFilter();
const pdfAsset = file => path.join(APP, 'assets/pdf', file);

test('builder drops only unused OCR assets and retains the PDF runtime', () => {
  const ocrDir = path.join(APP, 'assets/ocr');
  for (const file of [...fs.readdirSync(ocrDir).map(name => path.join(ocrDir, name)),
    ...['tesseract.min.js', 'tesseract-LICENSE.txt'].map(name => path.join(APP, 'assets/vendor', name))]) {
    assert.equal(matcher(file, fs.lstatSync(file)), false, path.relative(APP, file));
  }
  for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs', 'pdfjs-LICENSE.txt']) {
    const file = pdfAsset(name);
    assert.equal(matcher(file, fs.lstatSync(file)), true, name);
  }
});

function makePdf(withText) {
  const content = withText
    ? 'BT /F0 18 Tf 40 100 Td (Dexerion fixture) Tj ET'
    : 'q 30 0 0 30 40 100 cm /Im0 Do Q';
  const resource = withText
    ? '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
    : '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n\0\nendstream';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << '
      + (withText ? '/Font << /F0 5 0 R >>' : '/XObject << /Im0 5 0 R >>') + ' >> /Contents 4 0 R >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
    resource
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n'
    + offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
    + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Uint8Array.from(Buffer.from(pdf, 'latin1'));
}

test('vendored PDF.js keeps text extraction and can open a valid image-only PDF', async () => {
  const pdfjs = await import(pathToFileURL(pdfAsset('pdf.min.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(pdfAsset('pdf.worker.min.mjs')).href;
  for (const withText of [true, false]) {
    const task = pdfjs.getDocument({ data: makePdf(withText), isEvalSupported: false });
    try {
      const doc = await task.promise;
      assert.equal(doc.numPages, 1);
      const page = await doc.getPage(1);
      const content = await page.getTextContent();
      assert.equal(content.items.map(item => item.str).join(' ').trim(), withText ? 'Dexerion fixture' : '');
      if (!withText) assert((await page.getOperatorList()).fnArray.includes(pdfjs.OPS.paintImageXObject));
    } finally { await task.destroy(); }
  }
});

const archive = process.env.DEX_PDF_PACKAGE_ASAR;
test('installed app archive omits unused OCR and preserves the PDF runtime byte for byte',
  { skip: !archive }, () => {
    const asar = require('@electron/asar');
    const entries = asar.listPackage(archive).map(name => name.replaceAll('\\', '/'));
    assert(entries.includes('/main.js'), 'expected a packaged Dexerion application');
    assert(!entries.some(name => /^\/assets\/(?:ocr(?:\/|$)|vendor\/tesseract(?:-LICENSE\.txt|\.min\.js)$)/.test(name)),
      'the packaged application still contains unused OCR assets');
    for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs', 'pdfjs-LICENSE.txt']) {
      assert(entries.includes('/assets/pdf/' + file), 'missing packaged PDF asset: ' + file);
      assert.deepEqual(asar.extractFile(archive, path.join('assets', 'pdf', file)), fs.readFileSync(pdfAsset(file)));
    }
  });
