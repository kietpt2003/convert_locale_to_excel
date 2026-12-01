import ExcelJS from 'exceljs';

import generateJsFile, { generateJsObject } from './generateJsFile.js';
import generateExcelBuffer, { addTranslationWorksheet } from './generateExcelBuffer.js';

export class LanguageKeyExportValidationError extends Error {}

export interface LanguageKeyExportFile {
  body: Buffer;
  contentType: string;
  fileName: string;
}

function safeFilePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'language-keys';
}

function sheetName(group: string, index: number, usedNames: Set<string>): string {
  const base = group.replace(/[\\/\?\*\[\]:\u0000-\u001f]/g, '-').replace(/^'+|'+$/g, '').slice(0, 31) || `Group ${index + 1}`;
  let name = base;
  let suffix = 1;
  while (usedNames.has(name.toLowerCase())) {
    const ending = ` (${suffix++})`;
    name = `${base.slice(0, 31 - ending.length)}${ending}`;
  }
  usedNames.add(name.toLowerCase());
  return name;
}

export async function createLanguageKeyExport(input: unknown): Promise<LanguageKeyExportFile> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new LanguageKeyExportValidationError('Invalid export payload.');
  const { format, rows, fileName } = input as Record<string, unknown>;
  if (format !== 'js' && format !== 'xlsx') throw new LanguageKeyExportValidationError('format must be js or xlsx.');
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 50_000) throw new LanguageKeyExportValidationError('rows must contain 1 to 50000 language keys.');
  if (fileName !== undefined && typeof fileName !== 'string') throw new LanguageKeyExportValidationError('fileName must be a string.');

  const groups = new Map<string, Record<string, string>>();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.group !== 'string' || typeof row.key !== 'string' || !row.key || typeof row.value !== 'string') {
      throw new LanguageKeyExportValidationError('Each row must contain string group, key and value; key cannot be empty.');
    }
    let dictionary = groups.get(row.group);
    if (!dictionary) { dictionary = Object.create(null) as Record<string, string>; groups.set(row.group, dictionary); }
    if (Object.prototype.hasOwnProperty.call(dictionary, row.key)) throw new LanguageKeyExportValidationError('Duplicate key in the same language group.');
    dictionary[row.key] = row.value;
  }

  const baseName = safeFilePart(typeof fileName === 'string' ? fileName : 'language-keys');
  const groupEntries = Array.from(groups.entries());
  const outputName = groups.size === 1 && groupEntries[0][0] ? `${baseName}-${safeFilePart(groupEntries[0][0])}` : baseName;

  if (format === 'js') {
    const source = groups.size === 1 ? generateJsFile(groupEntries[0][1]) :
      `export default {\n${groupEntries.map(([group, dictionary]) => `  [${JSON.stringify(group)}]: ${generateJsObject(dictionary).replace(/\n/g, '\n  ')},`).join('\n')}\n};\n`;
    return { body: Buffer.from(source, 'utf8'), contentType: 'application/javascript; charset=utf-8', fileName: `${outputName}.js` };
  }

  if (groups.size === 1) {
    return { body: Buffer.from(await generateExcelBuffer(groupEntries[0][1])), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileName: `${outputName}.xlsx` };
  }
  const workbook = new ExcelJS.Workbook();
  const usedNames = new Set<string>();
  groupEntries.forEach(([group, dictionary], index) => {
    const sheet = addTranslationWorksheet(workbook, dictionary, sheetName(group, index, usedNames));
    // Preserve the exact group even if Excel requires a sanitized/shortened sheet name.
    sheet.getCell('C1').value = 'Group';
    Object.keys(dictionary).forEach((_key, rowIndex) => { sheet.getCell(rowIndex + 2, 3).value = group; });
    sheet.getColumn(3).width = 30;
  });
  return { body: Buffer.from(await workbook.xlsx.writeBuffer()), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileName: `${outputName}.xlsx` };
}
