import ExcelJS from 'exceljs';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import { setImmediate as yieldToIO } from 'node:timers/promises';
import { CatalogError } from '../../shared/catalogError.js';
import { formatCellValue } from '../../shared/catalogFields.js';

/** @import { Writable } from 'node:stream' */
/** @import { Cell, FieldType, RegistryRow, TableField, Values } from '../../shared/catalogTypes' */
/** @import { ExportSheet } from '../catalog/exportSheets.js' */
// ExcelJS 4.4 omits these streaming properties from its declarations.
/** @typedef {ExcelJS.stream.xlsx.WorkbookWriter & { stream: Writable, zip: import('node:events').EventEmitter & { abort(): void } }} WorkbookWriter */
/** @typedef {ExcelJS.Worksheet & { useSharedStrings: boolean, stream: { pipes?: Writable[] } }} WorksheetWriter */

const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;
const MAX_TEXT = 32_767;
const MAX_LINE_FEEDS = 253;
const MAX_SHEET_NAME = 31;
const MAX_DISPLAY_WIDTH = 52;
const ROW_BATCH_SIZE = 100;
const unpairedSurrogate = /\p{Surrogate}/gu;
const dateFormats = { date: 'dd.mm.yyyy', datetime: 'dd.mm.yyyy hh:mm', month: 'mm.yyyy' };

/** @param {string} name @param {Set<string>} used */
function sheetName(name, used) {
  const base = name.replace(unpairedSurrogate, '\ufffd').replace(/[\x00-\x1f\x7f\ufffe\uffff:*?/\\[\]]/g, ' ')
    .replace(/^[\s']+|[\s']+$/g, '') || 'Раздел';
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? '' : ' (' + number + ')';
    // ExcelJS counts UTF-16 units. Cutting in the middle of an emoji would corrupt its name.
    const prefix = base.slice(0, MAX_SHEET_NAME - suffix.length).replace(/[\ud800-\udbff]$/, '').replace(/[\s']+$/, '');
    const candidate = prefix + suffix;
    const key = candidate.normalize('NFC').toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      return candidate;
    }
  }
}

/** @param {string} value @param {string} location */
function textValue(value, location) {
  if (value.length > MAX_TEXT || (value.match(/\n/g)?.length ?? 0) > MAX_LINE_FEEDS) {
    throw new CatalogError(`${location}: Excel допускает до 32 767 символов и 253 переносов строки в ячейке.`);
  }
  if (value.search(unpairedSurrogate) !== -1) {
    throw new CatalogError(`${location}: текст содержит символы, которые невозможно сохранить в файле Excel.`);
  }
  // Excel uses ST_Xstring escapes for XML-forbidden characters and carriage returns.
  // Escape literal _xHHHH_ prefixes in the same pass, so Excel displays them verbatim.
  return value.replace(/_(?=x[0-9a-fA-F]{4}_)|[\x00-\x08\x0b-\x1f\x7f\ufffe\uffff]/g,
    char => '_x' + char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '_');
}

/** @param {keyof typeof dateFormats} type @param {string} raw @param {string} location */
function calendarValue(type, raw, location) {
  const day = type === 'month' ? raw + '-01' : raw;
  const iso = type === 'datetime' ? day + ':00.000Z' : day + 'T00:00:00.000Z';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== iso) {
    throw new CatalogError(`${location}: неверное календарное значение.`);
  }
  // ExcelJS serials agree with Excel starting after its fictitious 29 February 1900.
  return iso < '1900-03-01' ? raw : date;
}

/**
 * @param {FieldType} type
 * @param {Cell} raw
 * @param {string} location
 * @returns {string | number | boolean | Date | null}
 */
function exportValue(type, raw, location) {
  if (raw == null) return null;
  switch (type) {
    case 'files':
      if (Array.isArray(raw) && raw.every(file => typeof file?.name === 'string')) {
        return raw.length ? textValue(formatCellValue(type, raw), location) : null;
      }
      break;
    case 'text':
    case 'select':
    case 'color':
      if (typeof raw === 'string') return textValue(raw, location);
      break;
    case 'checkbox':
      if (typeof raw === 'boolean') return raw;
      break;
    case 'number': {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) break;
      const abs = Math.abs(raw);
      // Store the original decimal spelling as text if Excel's numeric range or precision would lose it.
      if ((abs !== 0 && abs < 2.2250738585072014e-308) || abs > 9.99999999999999e307
        || Number(raw.toPrecision(15)) !== raw) return String(raw);
      return raw;
    }
    case 'date':
    case 'datetime':
    case 'month':
      if (typeof raw === 'string') return calendarValue(type, raw, location);
      break;
  }
  throw new CatalogError(`${location}: значение не соответствует типу поля.`);
}

/** @param {WorksheetWriter} sheet @param {ExcelJS.Row} row */
function commitRow(sheet, row) {
  // ExcelJS 4.4's plain-string reader loses empty strings and mishandles ST_Xstring escapes/XML entities.
  // Keep shared strings only for affected rows. WorkbookWriter.addWorksheet explicitly supports
  // changing the public useSharedStrings flag mid-sheet; no cell internals need to be changed.
  const values = row.values;
  sheet.useSharedStrings = (Array.isArray(values) ? values : Object.values(values)).some(value => typeof value === 'string'
    && (value === '' || /_x[0-9A-F]{4}_|&(?:amp|lt|gt|apos|quot);/.test(value)));
  row.commit();
}

/**
 * @param {WorksheetWriter} sheet
 * @param {string} name
 * @param {TableField[]} fields
 * @param {RegistryRow[]} sample
 */
function addHeader(sheet, name, fields, sample) {
  // Streaming worksheets write the column definitions before the first row.
  for (const [column, field] of fields.entries()) {
    const sampleLengths = sample.map(row => {
      const value = row.values[field.key];
      return value == null ? 0 : formatCellValue(field.type, value).length + 2;
    });
    sheet.getColumn(column + 1).width = Math.min(MAX_DISPLAY_WIDTH, Math.max(12, field.label.length + 5, ...sampleLengths));
  }
  const header = sheet.addRow(fields.map(field => textValue(field.label, `Раздел «${name}», название столбца`)));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF315777' } };
  commitRow(sheet, header);
}

/** @param {Iterable<RegistryRow>} rows @returns {Generator<RegistryRow[], void, void>} */
function* batches(rows) {
  /** @type {RegistryRow[]} */
  let batch = [];
  for (const row of rows) {
    batch.push(row);
    if (batch.length === ROW_BATCH_SIZE) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

/**
 * @param {WorksheetWriter} sheet
 * @param {string} name
 * @param {TableField[]} fields
 * @param {Values} values
 * @param {number} number
 */
function addRecord(sheet, name, fields, values, number) {
  const row = sheet.getRow(number);
  for (const [column, field] of fields.entries()) {
    const raw = values[field.key];
    if (raw == null) continue;
    const cell = row.getCell(column + 1);
    cell.value = exportValue(field.type, raw, `Раздел «${name}», строка ${row.number}, поле «${field.label}»`);
    if (cell.value instanceof Date && (field.type === 'date' || field.type === 'datetime' || field.type === 'month')) {
      cell.numFmt = dateFormats[field.type];
    }
  }
  // Preserve empty records, including the last record, across a workbook round trip.
  if (!row.hasValues) row.height = sheet.properties.defaultRowHeight;
  commitRow(sheet, row);
}

/** @param {WorksheetWriter} sheet @param {Writable} output @returns {Promise<void> | undefined} */
function flushSheet(sheet, output) {
  // ExcelJS 4.4's StreamBuf ignores backpressure. An empty write to its ZIP
  // destination completes only after previously queued XML has been consumed.
  const destination = sheet.stream.pipes?.[0];
  if (!destination) return;
  return new Promise((resolve, reject) => {
    output.once('error', reject);
    destination.write(Buffer.alloc(0), error => {
      output.off('error', reject);
      if (error) reject(error);
      else resolve();
    });
  });
}

/**
 * @param {WorkbookWriter} workbook
 * @param {ExportSheet} section
 * @param {Set<string>} used
 * @param {() => void} check
 */
async function addSheet(workbook, { name, fields, rows }, used, check) {
  const tooLarge = () => new CatalogError(`Раздел «${name}»: лист Excel вмещает от 1 до 16 384 столбцов и до 1 048 575 записей с заголовком.`);
  if (!fields.length || fields.length > MAX_COLUMNS || (Array.isArray(rows) && rows.length >= MAX_ROWS)) throw tooLarge();
  const sheet = /** @type {WorksheetWriter} */ (workbook.addWorksheet(sheetName(name, used), { views: [{ state: 'frozen', ySplit: 1 }] }));
  let count = 0;
  for (const batch of batches(rows)) {
    if (count + batch.length >= MAX_ROWS) throw tooLarge();
    if (!count) addHeader(sheet, name, fields, batch);
    for (const { values } of batch) {
      addRecord(sheet, name, fields, values, count + 2);
      count++;
    }
    await yieldToIO();
    check();
    await flushSheet(sheet, workbook.stream);
    check();
  }
  if (!count) addHeader(sheet, name, fields, []);
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: count + 1, column: fields.length } };
  sheet.commit();
  return count;
}

/**
 * @param {ExportSheet[]} sheets
 * @param {string} filePath
 * @param {() => void} [assertCurrent]
 * @returns {Promise<number>}
 */
export async function writeWorkbook(sheets, filePath, assertCurrent = () => {}) {
  if (!sheets.length) throw new CatalogError('Выберите хотя бы один раздел для экспорта.');
  const output = createWriteStream(filePath);
  // A disk error can arrive while the next batch is being prepared, before commit().
  /** @type {unknown} */
  let outputError;
  const outputDone = finished(output).catch(error => { outputError = error; });
  function check() {
    if (outputError) throw outputError;
    assertCurrent();
  }
  // Ordinary strings need no workbook-wide dictionary; commitRow preserves escaped text.
  const workbook = /** @type {WorkbookWriter} */ (new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: output, useStyles: true, useSharedStrings: false,
  }));
  workbook.zip.on('error', (/** @type {Error} */ error) => output.destroy(error));
  const used = new Set(['history']); // Reserved by Excel, including in mixed case.
  try {
    let count = 0;
    for (const section of sheets) {
      check();
      count += await addSheet(workbook, section, used, check);
    }
    await Promise.all([outputDone.then(check), workbook.commit()]);
    return count;
  } catch (error) {
    workbook.zip.abort();
    output.destroy();
    await outputDone;
    throw error;
  }
}
