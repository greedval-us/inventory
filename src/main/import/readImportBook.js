import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { CatalogError } from '../../shared/catalogError.js';
import { formatCellValue } from '../../shared/catalogFields.js';
import { prepareImportFields } from '../catalog/cellValues.js';
import { excelValue, importCell, isEmpty } from './excelCell.js';
import { sourceValues } from './sourceValues.js';

/** @import { Cell, ExcelImportReport, TableField, Values } from '../../shared/catalogTypes' */
/** @import { ImportField } from '../catalog/cellValues.js' */
/** @import { OriginalValues } from './sourceValues.js' */
/** @typedef {ExcelJS.CellValue | CatalogError} SourceCell */
/** @typedef {Omit<ExcelImportReport, 'revision'> & { rows: Values[] }} Inspection */
/** @typedef {{ sheetNames: string[], inspect(name: string, hasHeader: boolean, fields: TableField[]): Inspection }} ImportBook */

const MAX_ISSUES = 100;
const PREVIEW_ROWS = 5;
const PREVIEW_LENGTH = 180;

/** @param {ExcelJS.Row} row @param {OriginalValues} originals */
function rowValues(row, originals) {
  /** @type {Map<number, SourceCell>} */
  const values = new Map();
  row.eachCell((cell, column) => {
    try {
      if (cell.type === ExcelJS.ValueType.Merge && !isEmpty(excelValue(cell.master, originals))) {
        throw new CatalogError('Разъедините ячейки и укажите значение каждого поля отдельно.');
      }
      const raw = excelValue(cell, originals);
      if (!isEmpty(raw)) values.set(column, raw);
    } catch (error) {
      if (!(error instanceof CatalogError)) throw error;
      values.set(column, error);
    }
  });
  return values;
}

/** @param {TableField} field @param {Cell | undefined} value */
function previewText(field, value) {
  if (value == null) return '';
  return shortText(formatCellValue(field.type, value));
}

/** @param {string} text */
function shortText(text) {
  return text.length > PREVIEW_LENGTH ? text.slice(0, PREVIEW_LENGTH) + '…' : text;
}

/** @param {SourceCell} raw */
function headerText(raw) {
  if (raw == null || raw instanceof CatalogError) return '';
  if (raw instanceof Date) return Number.isFinite(raw.getTime()) ? raw.toISOString().replace(/T00:00:00\.000Z$/, '') : '';
  return shortText(String(typeof raw === 'object' && 'error' in raw ? raw.error : raw));
}

/**
 * @param {ExcelJS.Worksheet} sheet
 * @param {boolean} hasHeader
 * @param {ImportField[]} fields
 * @param {boolean} date1904
 * @param {OriginalValues} originals
 */
function inspectSheet(sheet, hasHeader, fields, date1904, originals) {
  /** @type {Inspection} */
  const result = { rows: [], rowCount: 0, issueCount: 0, issues: [], preview: [], sourceHeaders: hasHeader ? fields.map(() => '') : [] };
  const columns = fields.map((field, index) => ({ field, column: index + 1, letter: sheet.getColumn(index + 1).letter }));
  let width = 0;
  /** @type {string | undefined} */
  let extraCell;

  /** @param {string} cell @param {string} field @param {string} message */
  function issue(cell, field, message) {
    result.issueCount++;
    if (result.issues.length < MAX_ISSUES) result.issues.push({ cell, field, message });
    result.rows.length = 0;
  }

  sheet.eachRow(row => {
    const values = rowValues(row, originals);
    if (!values.size) return;
    for (const column of values.keys()) {
      width = Math.max(width, column);
      if (column > fields.length && !extraCell) extraCell = row.getCell(column).address;
    }
    if (hasHeader && row.number === 1) {
      result.sourceHeaders = fields.map((_, index) => headerText(values.get(index + 1)));
      return;
    }
    result.rowCount++;
    /** @type {Values} */
    const record = {};
    const before = result.issueCount;
    for (const { field, column, letter } of columns) {
      const raw = values.get(column);
      try {
        if (raw instanceof CatalogError) throw raw;
        record[field.key] = importCell(field, raw, row.findCell(column), date1904, originals);
      } catch (error) {
        if (!(error instanceof CatalogError)) throw error;
        issue(letter + row.number, field.label, error.message);
      }
    }
    if (before === result.issueCount && result.preview.length < PREVIEW_ROWS) {
      result.preview.push(fields.map(field => previewText(field, record[field.key])));
    }
    if (!result.issueCount) result.rows.push(record);
  });
  if (!width) {
    issue('A1', '', 'Лист пуст. Выберите лист с данными.');
  } else if (width !== fields.length) {
    // Keep the structural error visible even when many row-level errors have already been reported.
    const cell = extraCell ?? sheet.getColumn(width + 1).letter + '1';
    const field = fields[width]?.label ?? '';
    const message = `Количество столбцов на листе — ${width}, в разделе — ${fields.length}. Проверьте порядок и число столбцов.`;
    result.issueCount++;
    result.issues.unshift({ cell, field, message });
    result.issues.length = Math.min(result.issues.length, MAX_ISSUES);
    result.rows.length = 0;
  } else if (!result.rowCount) {
    issue('A2', '', 'После заголовка нет строк для добавления. Добавьте данные или укажите, что лист без заголовка.');
  }
  return result;
}

/** @param {string} filePath @returns {Promise<ImportBook>} */
export async function readImportBook(filePath) {
  const workbook = new ExcelJS.Workbook();
  /** @type {OriginalValues} */
  let originals;
  try {
    const bytes = await readFile(filePath);
    // ExcelJS declares an ArrayBuffer. A pooled Buffer may cover just part of its backing store.
    const contents = bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    await workbook.xlsx.load(contents);
    originals = await sourceValues(bytes, workbook.worksheets);
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (typeof code === 'string' && ['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes(code)) {
      throw new CatalogError('Файл Excel недоступен. Проверьте путь и права на чтение.');
    }
    throw new CatalogError('Не удалось прочитать книгу. Проверьте, что это исправный файл .xlsx без пароля.');
  }
  if (!workbook.worksheets.length) throw new CatalogError('В книге Excel нет листов с ячейками.');
  return {
    sheetNames: workbook.worksheets.map(sheet => sheet.name),
    inspect(sheetName, hasHeader, fields) {
      const sheet = workbook.worksheets.find(item => item.name === sheetName);
      if (!sheet || typeof hasHeader !== 'boolean') throw new CatalogError('Выберите лист и укажите, есть ли заголовок в первой строке.');
      return inspectSheet(sheet, hasHeader, prepareImportFields(fields), workbook.properties.date1904, originals);
    },
  };
}
