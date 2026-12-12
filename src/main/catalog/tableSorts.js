import { CatalogError } from '../../shared/catalogError.js';
import { dbNumber, dbString } from '../database/values.js';
import { getTable } from './tables.js';

/** @import { DatabaseSync, SQLOutputValue } from 'node:sqlite' */
/** @import { ColumnSort } from '../../shared/catalogTypes' */
/** @import { CatalogInput, Projection } from './types' */

/**
 * @param {Projection} table
 * @param {ColumnSort} sort
 */
export function requireSortField(table, sort) {
  const field = table.fields.find(field => field.key === sort?.key);
  if (!field || (sort.direction !== 'asc' && sort.direction !== 'desc')) {
    throw new CatalogError('Выберите существующий столбец и направление сортировки.');
  }
  return field;
}

/**
 * @param {Record<string, SQLOutputValue>} row
 * @returns {ColumnSort}
 */
function readSort({ field_key, direction }) {
  if (direction !== 'asc' && direction !== 'desc') throw new CatalogError('Некорректное направление сортировки в базе данных.');
  return { key: dbString(field_key), direction };
}

/** @param {DatabaseSync} db */
export function listTableSorts(db) {
  /** @type {import('../../shared/inventoryApi').Sorts} */
  const sorts = {};
  for (const row of db.prepare('SELECT table_id, field_key, direction FROM catalog_table_sorts').iterate()) {
    sorts[dbNumber(row.table_id)] = readSort(row);
  }
  return sorts;
}

/**
 * @param {DatabaseSync} db
 * @param {number} tableId
 */
export function getTableSort(db, tableId) {
  const row = db.prepare('SELECT field_key, direction FROM catalog_table_sorts WHERE table_id = ?').get(tableId);
  return row && readSort(row);
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'setTableSort'>} input
 */
export function setTableSort(db, input) {
  const table = getTable(db, input?.tableId);
  const sort = input.sort;
  if (sort === null) {
    db.prepare('DELETE FROM catalog_table_sorts WHERE table_id = ?').run(table.id);
    return null;
  }
  const field = requireSortField(table, sort);
  db.prepare(`INSERT INTO catalog_table_sorts(table_id, field_key, direction) VALUES (?, ?, ?)
    ON CONFLICT(table_id) DO UPDATE SET field_key = excluded.field_key, direction = excluded.direction`)
    .run(table.id, field.key, sort.direction);
  return { key: field.key, direction: sort.direction };
}
