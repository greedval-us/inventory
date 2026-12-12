import { DatabaseSync } from 'node:sqlite';
import { CatalogError } from '../../shared/catalogError.js';
import { requireCollection } from './collections.js';
import { iterateOrderedRows } from './recordPages.js';
import { positiveId } from './schema.js';
import { matchingRecords } from './searchFilter.js';
import { listTableSorts } from './tableSorts.js';
import { getTable } from './tables.js';

/** @import { TableField, TableSchema, RegistryRow } from '../../shared/catalogTypes' */
/** @import { ExportSelection } from '../../shared/inventoryApi' */
/** @typedef {{ name: string, fields: TableField[], rows: Iterable<RegistryRow> }} ExportSheet */

/**
 * @param {TableSchema} table
 * @param {string[]} keys
 */
function selectedFields(table, keys) {
  if (!Array.isArray(keys) || !keys.length) {
    throw new CatalogError(`Выберите хотя бы один столбец раздела «${table.name}».`);
  }
  const available = new Map(table.fields.map(field => [field.key, field]));
  return Array.from(keys, key => {
    const field = available.get(key);
    if (!field) throw new CatalogError(`Столбец раздела «${table.name}» удалён или выбран повторно. Проверьте выбор.`);
    available.delete(key);
    return field;
  });
}

/**
 * @param {DatabaseSync} db
 * @param {ExportSelection} input
 */
function exportSelection(db, input) {
  if (!input || !Array.isArray(input.sections) || !input.sections.length) {
    throw new CatalogError('Выберите хотя бы один раздел для экспорта.');
  }
  const { tableId, collectionId, query, field } = input;
  if (tableId !== null) positiveId(tableId);
  if (collectionId !== null) requireCollection(db, collectionId);
  if (tableId !== null && collectionId !== null) throw new CatalogError('Выберите одну область для экспорта.');
  if (typeof query !== 'string' || typeof field !== 'string') throw new CatalogError('Укажите текст и поле для поиска.');

  const { sql, params } = matchingRecords({ tableId, collectionId, query, field });
  const matchingIds = `SELECT id FROM (${sql}) WHERE table_id = ?`;
  const filtered = Boolean(query.trim() || field.trim());
  /** @type {Set<number>} */
  const seen = new Set();
  /** @type {{ table: TableSchema, fields: TableField[] }[]} */
  const sheets = [];
  for (const selection of input.sections) {
    const table = getTable(db, selection?.tableId);
    if ((tableId !== null && table.id !== tableId) || (collectionId !== null && table.collectionId !== collectionId)) {
      throw new CatalogError('Один из разделов не входит в выбранную область экспорта.');
    }
    if (seen.has(table.id)) throw new CatalogError('Раздел выбран повторно.');
    seen.add(table.id);
    const fields = selectedFields(table, selection.fieldKeys);
    sheets.push({ table, fields });
  }
  const match = filtered && db.prepare(matchingIds + ' LIMIT 1');
  const selected = sheets.filter(({ table }) => !match || match.get(...params, table.id));
  return { sheets: selected, matchingIds, params };
}

// Check the selection before the save dialog without sorting or materializing records.
/**
 * @param {DatabaseSync} db
 * @param {ExportSelection} input
 */
export function exportSheetNames(db, input) {
  return exportSelection(db, input).sheets.map(({ table }) => table.name);
}

/**
 * @param {DatabaseSync} db
 * @param {ExportSelection} input
 * @returns {ExportSheet[]}
 */
function sheetIterators(db, input) {
  const { sheets, matchingIds, params } = exportSelection(db, input);
  const sorts = listTableSorts(db);
  return sheets.map(({ table, fields }) => {
    const rows = iterateOrderedRows(db, table, matchingIds, [...params, table.id], { fields, sort: sorts[table.id] ?? null });
    return { name: table.name, fields, rows };
  });
}

/**
 * @param {DatabaseSync} db
 * @param {ExportSelection} input
 */
export function exportSheets(db, input) {
  return sheetIterators(db, input).map(sheet => ({ ...sheet, rows: Array.from(sheet.rows) }));
}

/**
 * @template T
 * @param {string} filePath
 * @param {ExportSelection} input
 * @param {(sheets: ExportSheet[]) => Promise<T>} consume
 * @returns {Promise<T>}
 */
export async function withExportSheets(filePath, input, consume) {
  // A separate WAL reader keeps every sheet in the same snapshot while the
  // application connection remains available between asynchronous XLSX writes.
  const reader = new DatabaseSync(filePath, { readOnly: true });
  try {
    reader.exec('BEGIN');
    return await consume(sheetIterators(reader, input));
  } finally {
    reader.close();
  }
}
