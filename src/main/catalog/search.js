import { CatalogError } from '../../shared/catalogError.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, lastPageOffset } from '../../shared/registryPaging.js';
import { requireCollection } from './collections.js';
import { getTable, listSearchTables } from './tables.js';
import { positiveId } from './schema.js';
import { matchingRecords } from './searchFilter.js';
import { newestPage, orderedRows, readPage, readTableRows } from './recordPages.js';
import { getTableSort, listTableSorts } from './tableSorts.js';
import { dbNumber } from '../database/values.js';

/** @import { DatabaseSync } from 'node:sqlite' */
/** @import { RecordGroup, RegistryRow } from '../../shared/catalogTypes' */
/** @import { CatalogInput } from './types' */

/** @param {number} offset @param {number} limit */
function validatePage(offset, limit) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new CatalogError('Некорректные параметры страницы.');
  }
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'searchRecords'>} [input]
 * @returns {{rows: RegistryRow[], total: number}}
 */
export function searchRecords(db, input = {}) {
  const { offset = 0, limit = DEFAULT_PAGE_SIZE, tableId } = input;
  validatePage(offset, limit);
  const { sql, params } = matchingRecords(input);
  const total = dbNumber(db.prepare(`SELECT count(*) AS total FROM (${sql})`).get(...params)?.total);
  const sort = input.sort === undefined && tableId != null ? getTableSort(db, tableId) : input.sort;
  if (sort != null) {
    const table = getTable(db, positiveId(tableId));
    const rows = orderedRows(db, table, `SELECT id FROM (${sql})`, params, { sort, limit, offset, total });
    return { rows, total };
  }
  const matches = newestPage(db, sql).all(...params, limit, offset);
  return { rows: readPage(db, matches), total };
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'searchRecordGroups'>} [input]
 * @returns {RecordGroup[]}
 */
export function searchRecordGroups(db, { collectionId, tableIds, query, field, offsets = {}, sorts = listTableSorts(db), limit = DEFAULT_PAGE_SIZE } = {}) {
  validatePage(0, limit);
  if (!offsets || typeof offsets !== 'object' || Array.isArray(offsets)) {
    throw new CatalogError('Укажите страницы разделов.');
  }
  for (const [id, offset] of Object.entries(offsets)) {
    if (String(positiveId(Number(id))) !== id) throw new CatalogError('Некорректный идентификатор раздела.');
    validatePage(offset, limit);
  }
  if (!sorts || typeof sorts !== 'object' || Array.isArray(sorts)) {
    throw new CatalogError('Укажите сортировку по разделам.');
  }
  if (tableIds !== undefined) {
    if (!Array.isArray(tableIds) || new Set(tableIds).size !== tableIds.length) {
      throw new CatalogError('Укажите разделы без повторений.');
    }
    for (const id of tableIds) positiveId(id);
  }

  if (collectionId != null) requireCollection(db, collectionId);
  const tables = tableIds === undefined ? listSearchTables(db, collectionId) : tableIds.map(id => getTable(db, id))
    .filter(table => collectionId == null || table.collectionId === collectionId).sort((left, right) => left.id - right.id);
  let { sql, params } = matchingRecords({ collectionId: collectionId ?? null, query: query ?? '', field: field ?? null });
  if (tableIds !== undefined) {
    // Keep global name matching while restricting the work to the requested sections.
    sql = `SELECT id, table_id FROM (${sql}) WHERE table_id IN (SELECT value FROM json_each(?))`;
    params = [...params, JSON.stringify(tableIds)];
  }
  const counts = db.prepare(`SELECT table_id, count(*) AS total FROM (${sql}) GROUP BY table_id`).all(...params);
  const totals = new Map(counts.map(row => [dbNumber(row.table_id), dbNumber(row.total)]));
  const matchingIds = `SELECT id FROM (${sql}) WHERE table_id = ?`;
  const natural = newestPage(db, matchingIds);

  return tables.map(table => {
    const tableId = table.id;
    const total = totals.get(tableId) ?? 0;
    const requested = offsets[tableId] ?? 0;
    const offset = requested >= total ? lastPageOffset(total, limit) : requested;
    /** @type {RegistryRow[]} */
    let rows = [];
    if (total && sorts[tableId] != null) {
      rows = orderedRows(db, table, matchingIds, [...params, tableId], { sort: sorts[tableId], limit, offset, total });
    } else if (total) {
      const ids = natural.all(...params, tableId, limit, offset).map(row => dbNumber(row.id));
      rows = readTableRows(db, table, ids);
    }
    return { tableId, rows, total, offset };
  });
}
