import { readRecord } from './records.js';
import { columnKey, storedRows } from './storedRows.js';
import { getTable } from './tables.js';
import { physicalName } from '../database/recordSchema.js';
import { dbNumber, dbString } from '../database/values.js';
import { requireSortField } from './tableSorts.js';
import { formatCellValue } from '../../shared/catalogFields.js';
import { CatalogError } from '../../shared/catalogError.js';
import { sortedPage } from './sortedPage.js';

/** @import { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite' */
/** @import { TableField, TableSchema, RegistryRow } from '../../shared/catalogTypes' */
/** @import { PageOptions, Projection, StoredRow } from './types' */
/** @typedef {{ id: number, value: string | null }} TextKey */

const NEWEST_FIRST = 'id DESC';
const SORTED_BATCH_SIZE = 256;

/** @param {DatabaseSync} db @param {string} query */
export function newestPage(db, query) {
  return db.prepare(query + ' ORDER BY ' + NEWEST_FIRST + ' LIMIT ? OFFSET ?');
}

/**
 * @param {DatabaseSync} db
 * @param {Projection} table
 * @param {string} clause
 * @param {SQLInputValue[]} params
 */
function* selectRows(db, table, clause, params) {
  const rows = storedRows(db, physicalName(table.id), table.fields, clause, params);
  for (const row of rows) yield readRecord(table, row);
}

/**
 * @param {ReadonlyMap<number, RegistryRow>} byId
 * @param {number} id
 */
function requiredRow(byId, id) {
  const row = byId.get(id);
  if (!row) throw new CatalogError(`Не найдены данные записи №${id} в таблице раздела.`);
  return row;
}

/**
 * @param {DatabaseSync} db
 * @param {Projection} table
 * @param {number[]} ids
 * @returns {RegistryRow[]}
 */
export function readTableRows(db, table, ids) {
  if (!ids.length) return [];
  const rows = selectRows(db, table, 'WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)]);
  /** @type {Map<number, RegistryRow>} */
  const byId = new Map();
  for (const row of rows) byId.set(row.id, row);
  return ids.map(id => requiredRow(byId, id));
}

/** @type {Intl.Collator | undefined} */
let alphabet;

/**
 * @param {Iterable<StoredRow>} rows
 * @param {TableField} field
 * @returns {Generator<TextKey, void, void>}
 */
function* textSortKeys(rows, field) {
  const key = columnKey(field);
  for (const row of rows) {
    const raw = row[key] ?? null;
    const value = field.type === 'files' ? formatCellValue('files', raw) || null : raw === null ? null : dbString(raw).trim();
    yield { id: row.id, value };
  }
}

/**
 * @param {DatabaseSync} db
 * @param {TableSchema} table
 * @param {string} matches
 * @param {SQLInputValue[]} params
 * @param {PageOptions} options
 * @returns {Generator<RegistryRow, void, void>}
 */
export function* iterateOrderedRows(db, table, matches, params, options) {
  const { sort, fields = table.fields, limit = -1, offset = 0 } = options;
  const field = sort == null ? null : requireSortField(table, sort);
  const ascending = sort?.direction === 'asc';
  const projection = { id: table.id, fields };
  const where = `WHERE id IN (${matches})`;
  if (field?.type === 'text' || field?.type === 'select' || field?.type === 'files') {
    // SQLite's NOCASE only folds ASCII. Select page keys with Russian collation,
    // then fetch the requested columns in that order.
    const rows = storedRows(db, physicalName(table.id), [field], where, params);
    const sign = ascending ? 1 : -1;
    alphabet ??= new Intl.Collator('ru', { sensitivity: 'accent', numeric: true });
    const collate = alphabet.compare;
    /** @type {(a: TextKey, b: TextKey) => number} */
    const compare = (a, b) => {
      if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null) || b.id - a.id;
      return sign * collate(a.value, b.value) || b.id - a.id;
    };
    // Drop the text keys after sorting. Large exports need only the ordered IDs
    // and one batch of projected values, even when sorting by an unselected field.
    const ids = sortedPage(textSortKeys(rows, field), compare, options).map(row => row.id);
    for (let start = 0; start < ids.length; start += SORTED_BATCH_SIZE) {
      yield* readTableRows(db, projection, ids.slice(start, start + SORTED_BATCH_SIZE));
    }
    return;
  }
  // Numbers and flags are stored natively, calendar fields in sortable ISO format.
  const order = field ? `${columnKey(field)} ${ascending ? 'ASC' : 'DESC'} NULLS LAST, ${NEWEST_FIRST}` : NEWEST_FIRST;
  yield* selectRows(db, projection, `${where} ORDER BY ${order} LIMIT ? OFFSET ?`, [...params, limit, offset]);
}

/**
 * @param {DatabaseSync} db
 * @param {TableSchema} table
 * @param {string} matches
 * @param {SQLInputValue[]} params
 * @param {PageOptions} options
 */
export function orderedRows(db, table, matches, params, options) {
  return Array.from(iterateOrderedRows(db, table, matches, params, options));
}

/**
 * @param {DatabaseSync} db
 * @param {Record<string, SQLOutputValue>[]} matches
 * @returns {RegistryRow[]}
 */
export function readPage(db, matches) {
  /** @type {Map<number, number[]>} */
  const groups = new Map();
  for (const row of matches) {
    const tableId = dbNumber(row.table_id);
    const id = dbNumber(row.id);
    const ids = groups.get(tableId);
    if (ids) ids.push(id);
    else groups.set(tableId, [id]);
  }
  /** @type {Map<number, RegistryRow>} */
  const records = new Map();
  for (const [tableId, ids] of groups) {
    for (const record of readTableRows(db, getTable(db, tableId), ids)) records.set(record.id, record);
  }
  return matches.map(row => requiredRow(records, dbNumber(row.id)));
}
