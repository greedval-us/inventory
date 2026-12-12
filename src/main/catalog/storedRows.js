import { CatalogError } from '../../shared/catalogError.js';
import { dbNumber, dbString } from '../database/values.js';
import { readAttachment } from './attachments.js';
/** @import { DatabaseSync, SQLInputValue } from 'node:sqlite' */
/** @import { TableField } from '../../shared/catalogTypes' */
/** @import { StoredRow } from './types' */

/** @param {Pick<TableField, 'key'>} field */
export function columnKey(field) {
  if (typeof field.key !== 'string' || !/^f_[1-9]\d*$/.test(field.key)) {
    throw new CatalogError('Некорректный ключ столбца в базе.');
  }
  return field.key;
}

/**
 * @param {DatabaseSync} db
 * @param {string} name
 * @param {TableField[]} fields
 * @param {string} [clause]
 * @param {SQLInputValue[]} [params]
 * @returns {Generator<StoredRow, void, void>}
 */
export function* storedRows(db, name, fields, clause = 'ORDER BY id', params = []) {
  // node:sqlite can truncate TEXT at an embedded NUL. BLOB preserves the full UTF-8 byte length.
  const columns = ['id'];
  for (const field of fields) {
    const key = columnKey(field);
    if (field.type === 'files') {
      // Keep each ordered attachment list in the same snapshot as its record.
      columns.push(`(SELECT json_group_array(json_object('id', id, 'name', name, 'size', size))
        FROM (SELECT id, name, size FROM catalog_attachments
          WHERE record_id = ${name}.id AND field_key = '${key}' ORDER BY position)) AS ${key}`);
    } else if (field.type === 'text' || field.type === 'select') {
      columns.push(`CAST(${key} AS BLOB) AS ${key}`);
    } else {
      columns.push(key);
    }
  }
  const select = db.prepare(`SELECT ${columns.join(', ')} FROM ${name} ${clause}`);
  for (const raw of select.iterate(...params)) {
    /** @type {StoredRow} */
    const row = { id: dbNumber(raw.id) };
    for (const { key, type } of fields) {
      const value = raw[key];
      if (type === 'files') {
        /** @type {unknown} */
        const files = JSON.parse(dbString(value));
        if (!Array.isArray(files)) throw new CatalogError('Некорректный список вложений.');
        row[key] = files.map(readAttachment);
      } else if (value === null) {
        row[key] = null;
      } else if (type === 'text' || type === 'select') {
        if (!(value instanceof Uint8Array)) throw new CatalogError('Некорректные данные текстового поля.');
        row[key] = Buffer.from(value).toString('utf8');
      } else {
        row[key] = type === 'number' || type === 'checkbox' ? dbNumber(value) : dbString(value);
      }
    }
    yield row;
  }
}

// Finish each read before writing. Both drivers allow the transaction to stay open between batches.
/**
 * @param {DatabaseSync} db
 * @param {string} name
 * @param {TableField[]} fields
 * @returns {Generator<StoredRow, void, void>}
 */
export function* rowsForUpdate(db, name, fields) {
  const limit = 256;
  let lastId = 0;
  while (true) {
    const batch = Array.from(storedRows(db, name, fields, 'WHERE id > ? ORDER BY id LIMIT ?', [lastId, limit]));
    yield* batch;
    const last = batch.at(-1);
    if (!last || batch.length < limit) return;
    lastId = last.id;
  }
}
