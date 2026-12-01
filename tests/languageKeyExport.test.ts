import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import vm from 'node:vm';
import express from 'express';
import ExcelJS from 'exceljs';

import generateJsFile from '../src/utils/generateJsFile.js';
import parseExcelToObjectV2 from '../src/utils/parseExcelToObject.v2.js';
import { createLanguageKeyExport, LanguageKeyExportValidationError } from '../src/utils/exportLanguageKeys.js';
import { exportLanguageKeys } from '../src/controllers/languageKeyExport.controller.js';

const readJs = (body: Buffer | string) => {
  const context = { module: { exports: {} }, executed: false };
  vm.runInNewContext(body.toString().replace(/^export default /, 'module.exports = '), context);
  assert.equal(context.executed, false);
  return context.module.exports as Record<string, any>;
};

test('shared JS generator preserves arbitrary keys, quotes, CRLF and template-like values', () => {
  const data = JSON.parse('{"normal":"Hello","with-dash":"  spaced  ","with.dot":"Line 1\\r\\nLine 2","__proto__":"own value"}');
  data['quote"key'] = '` ${executed = true} \\ \' " \u2028\u2029';
  const result = readJs(generateJsFile(data));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), data);
  assert.ok(Object.prototype.hasOwnProperty.call(result, '__proto__'));
});

test('single group exports a flat JS module and a compatible two-column Excel file', async () => {
  const rows = [
    { group: 'EN', key: 'hello.world', value: '  Hello\r\nworld  ' },
    { group: 'EN', key: 'empty', value: '' },
    { group: 'EN', key: 'formula', value: '=SUM(1,2)' },
  ];
  const js = await createLanguageKeyExport({ format: 'js', rows, fileName: 'partner-hub-language-keys' });
  assert.equal(js.fileName, 'partner-hub-language-keys-EN.js');
  const result = readJs(js.body);
  assert.equal(result['hello.world'], rows[0].value);
  assert.equal(result.empty, '');
  assert.equal(result.EN, undefined);

  const excel = await createLanguageKeyExport({ format: 'xlsx', rows });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excel.body as any);
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getCell('A1').value, 'Key');
  assert.equal(sheet.getCell('B1').value, 'Propose Content');
  assert.equal(sheet.getCell('B2').value, '  Hello\nworld  ');
  assert.equal(sheet.getCell('B4').value, '=SUM(1,2)');
  assert.equal(sheet.getCell('B4').type, ExcelJS.ValueType.String);
  assert.equal(sheet.rowCount, 4);
  const parsed = await parseExcelToObjectV2(excel.body, 1, 2);
  assert.equal(parsed['hello.world'], 'Hello\r\nworld');
  assert.equal(parsed.empty, '');
});

test('multiple groups preserve duplicate keys and exact group names in JS and Excel', async () => {
  const rows = [
    { group: 'EN?', key: 'same', value: 'first' },
    { group: 'EN*', key: 'same', value: 'second' },
    { group: '__proto__', key: 'same', value: 'third' },
  ];
  const js = await createLanguageKeyExport({ format: 'js', rows });
  const result = readJs(js.body);
  assert.equal(result['EN?'].same, 'first');
  assert.equal(result['EN*'].same, 'second');
  assert.equal(result.__proto__.same, 'third');
  assert.ok(Object.prototype.hasOwnProperty.call(result, '__proto__'));
  const excel = await createLanguageKeyExport({ format: 'xlsx', rows });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excel.body as any);
  assert.equal(new Set(workbook.worksheets.map(sheet => sheet.name.toLowerCase())).size, 3);
  workbook.worksheets.forEach((sheet, index) => {
    assert.equal(sheet.getCell('A2').value, 'same');
    assert.equal(sheet.getCell('B2').value, rows[index].value);
    assert.equal(sheet.getCell('C2').value, rows[index].group);
  });
});

test('invalid payloads and duplicate keys are rejected without silently dropping rows', async () => {
  const row = { group: 'EN', key: 'key', value: 'value' };
  for (const payload of [null, {}, { format: 'csv', rows: [row] }, { format: 'js', rows: [] },
    { format: 'js', rows: [row, row] }, { format: 'js', rows: [{ ...row, value: 1 }] },
    { format: 'js', rows: [{ ...row, key: '' }] }, { format: 'js', rows: Array(50_001).fill(row) }]) {
    await assert.rejects(createLanguageKeyExport(payload), LanguageKeyExportValidationError);
  }
  const file = await createLanguageKeyExport({ format: 'js', rows: [row], fileName: '../../bad\r\nname' });
  assert.doesNotMatch(file.fileName, /[\\/\r\n]/);
});

test('HTTP export returns real attachments for all rows, supports >100 KB and reports validation errors', async () => {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.post('/api/convert-key/export-language-keys', exportLanguageKeys);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/api/convert-key/export-language-keys`;
  try {
    const rows = Array.from({ length: 1249 }, (_, index) => ({ group: 'EN', key: `key_${index}`, value: 'value'.repeat(30) }));
    assert.ok(Buffer.byteLength(JSON.stringify(rows)) > 100 * 1024);
    for (const format of ['js', 'xlsx']) {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format, rows }) });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-disposition')!, new RegExp(`language-keys-EN\\.${format}`));
      assert.equal(response.headers.get('access-control-expose-headers'), 'Content-Disposition');
      const body = Buffer.from(await response.arrayBuffer());
      if (format === 'js') assert.equal(Object.keys(readJs(body)).length, rows.length);
      else {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(body as any);
        assert.equal(workbook.worksheets[0].rowCount - 1, rows.length);
      }
    }
    const invalid = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format: 'js', rows: [] }) });
    assert.equal(invalid.status, 400);
    assert.equal(typeof (await invalid.json()).message, 'string');
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
