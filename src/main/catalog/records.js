import { isDeepStrictEqual } from 'node:util';
import { CatalogError } from '../../shared/catalogError.js';
import { cellValue, prepareImportFields, recordSearch } from './cellValues.js';
import { getTable } from './tables.js';
import { physicalName } from './tableStorage.js';
import { positiveId } from './schema.js';
import { storedRows } from './storedRows.js';
import { attachmentValues, saveAttachmentValues } from './attachments.js';
import { prepareRecordCopy } from './copyTableData.js';
/** @import { DatabaseSync, SQLInputValue } from 'node:sqlite' */
/** @import { TableSchema, Values, RegistryRow } from '../../shared/catalogTypes' */
/** @import { RecordId } from '../../shared/inventoryApi' */
/** @import { CatalogInput, GetFileCopies, ImportRequest, Projection, RecordOptions, ResolveStaged, StoredRow } from './types' */

/** @param {Projection} table @param {StoredRow} row @returns {RegistryRow} */
export function readRecord(table, row) {
  /** @type {Values} */
  const values = {};
  for (const field of table.fields) {
    const value = row[field.key] ?? null;
    values[field.key] = field.type === 'checkbox' && value !== null ? Boolean(value) : value;
  }
  return { id: row.id, tableId: table.id, values };
}

/** @param {Projection} table */
function fieldKeys(table) {
  return new Set(table.fields.map(field => field.key));
}

/** @param {Projection} table */
function scalarKeys(table) {
  return table.fields.filter(field => field.type !== 'files').map(field => field.key);
}

/**
 * @param {DatabaseSync} db
 * @param {TableSchema} table
 * @param {Values} input
 * @param {RecordOptions} options
 */
function recordValues(db, table, input, { allowed, id = null, previous, resolveStaged }) {
  const { fields } = table;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new CatalogError('Укажите значения записи.');
  }
  if (Object.keys(input).some(key => !allowed.has(key))) {
    throw new CatalogError('Запись содержит неизвестный столбец.');
  }
  /** @type {Values} */
  const values = {};
  /** @type {SQLInputValue[]} */
  const sql = [];
  for (const field of fields) {
    const raw = Object.hasOwn(input, field.key) ? input[field.key] : previous?.[field.key];
    if (field.type === 'files') {
      const owner = { tableId: table.id, recordId: id, fieldKey: field.key };
      const files = previous?.[field.key];
      values[field.key] = attachmentValues(db, field, raw, Array.isArray(files) ? files : undefined, owner, resolveStaged);
      continue;
    }
    const value = cellValue(field, raw);
    values[field.key] = value;
    sql.push(typeof value === 'boolean' ? Number(value) : value);
  }
  return { values, search: recordSearch(fields, values), sql };
}

/**
 * @param {DatabaseSync} db
 * @param {TableSchema} table
 * @param {number} id
 * @param {Values} values
 * @param {Values} [previous]
 */
function saveFiles(db, table, id, values, previous) {
  for (const field of table.fields) {
    if (field.type !== 'files') continue;
    const files = values[field.key];
    const before = previous?.[field.key];
    if (!Array.isArray(files) || (before !== undefined && !Array.isArray(before))) {
      throw new CatalogError('Некорректный список вложений.');
    }
    if (files.length || before?.length) saveAttachmentValues(db, id, field.key, before ?? [], files);
  }
}

/**
 * @param {DatabaseSync} db
 * @param {TableSchema} table
 * @param {ResolveStaged} [resolveStaged]
 * @returns {(input: Values) => RegistryRow}
 */
function prepareRecordInsert(db, table, resolveStaged) {
  const columns = ['id', ...scalarKeys(table)];
  const physical = physicalName(table.id);
  const placeholders = columns.map(() => '?').join(', ');
  const insertIndex = db.prepare('INSERT INTO catalog_records(table_id, search_values) VALUES (?, ?)');
  const insertRow = db.prepare(`INSERT INTO ${physical}(${columns.join(', ')}) VALUES (${placeholders})`);
  const options = { allowed: fieldKeys(table), resolveStaged };
  return input => {
    const data = recordValues(db, table, input, options);
    const id = Number(insertIndex.run(table.id, data.search).lastInsertRowid);
    insertRow.run(id, ...data.sql);
    saveFiles(db, table, id, data.values);
    return { id, tableId: table.id, values: data.values };
  };
}

/** @param {DatabaseSync} db @param {ImportRequest} request */
export function importRecords(db, request) {
  const table = getTable(db, request?.tableId);
  if (!isDeepStrictEqual(table.fields, request.fields)) {
    throw new CatalogError('Поля раздела изменились. Откройте предварительный просмотр заново.');
  }
  if (!Array.isArray(request.rows)) throw new CatalogError('Укажите строки для импорта.');
  const insert = prepareRecordInsert(db, { ...table, fields: prepareImportFields(table.fields) });
  for (const values of request.rows) insert(values);
  return { added: request.rows.length };
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'saveRecord'>} request
 * @param {ResolveStaged} [resolveStaged]
 * @returns {RegistryRow}
 */
export function saveRecord(db, request, resolveStaged) {
  const table = getTable(db, request?.tableId);
  if (request.id == null) return prepareRecordInsert(db, table, resolveStaged)(request.values);

  const id = positiveId(request.id);
  const physical = physicalName(table.id);
  const [row] = storedRows(db, physical, table.fields, 'WHERE id = ?', [id]);
  if (!row) throw new CatalogError('Запись не найдена в выбранном разделе.');
  const previous = readRecord(table, row).values;
  const data = recordValues(db, table, request.values, { id, previous, resolveStaged, allowed: fieldKeys(table) });
  const keys = scalarKeys(table);
  if (keys.length) {
    const assignments = keys.map(key => `${key} = ?`).join(', ');
    db.prepare(`UPDATE ${physical} SET ${assignments} WHERE id = ?`).run(...data.sql, id);
  }
  db.prepare('UPDATE catalog_records SET search_values = ? WHERE id = ?').run(data.search, id);
  saveFiles(db, table, id, data.values, previous);
  return { id, tableId: table.id, values: data.values };
}

/** @param {DatabaseSync} db @param {RecordId} request @param {GetFileCopies} [getFileCopies] */
export function copyRecord(db, request, getFileCopies) {
  const table = getTable(db, request?.tableId);
  const id = positiveId(request.id);
  const { copyRow } = prepareRecordCopy(db, table, table, getFileCopies, id);
  return { id: copyRow(id), tableId: table.id };
}

/** @param {DatabaseSync} db @param {RecordId} request */
export function deleteRecord(db, request) {
  const id = positiveId(request?.id);
  const tableId = positiveId(request.tableId);
  const result = db.prepare('DELETE FROM catalog_records WHERE id = ? AND table_id = ?').run(id, tableId);
  if (!result.changes) throw new CatalogError('Запись не найдена в выбранном разделе.');
  return { id, tableId };
}
