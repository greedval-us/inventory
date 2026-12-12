import { CatalogError } from '../../shared/catalogError.js';
import { tableAttachments } from './attachments.js';
import { columnKey, rowsForUpdate } from './storedRows.js';
import { physicalName } from '../database/recordSchema.js';

/** @import { DatabaseSync } from 'node:sqlite' */
/** @import { GetFileCopies, Projection } from './types' */

/**
 * @param {DatabaseSync} db
 * @param {Projection} source
 * @param {Projection} copy
 * @param {GetFileCopies} [getFileCopies]
 * @param {number} [recordId]
 */
export function prepareRecordCopy(db, source, copy, getFileCopies, recordId) {
  /** @type {Map<string, string>} */
  const fieldKeys = new Map();
  for (const [index, field] of source.fields.entries()) {
    const target = copy.fields[index];
    if (!target) throw new CatalogError('Столбцы раздела изменились. Повторите копирование.');
    fieldKeys.set(columnKey(field), columnKey(target));
  }
  const files = tableAttachments(db, source.id, recordId);
  /** @type {ReadonlyMap<string, string>} */
  const copies = getFileCopies?.() ?? new Map();
  if (copies.size !== files.length || files.some(file => !copies.has(file.id))) {
    throw new CatalogError('Вложения раздела изменились. Повторите копирование.');
  }
  const insertFile = db.prepare('INSERT INTO catalog_attachments(id, record_id, field_key, position, name, size) VALUES (?, ?, ?, ?, ?, ?)');
  const insertRecord = db.prepare(`INSERT INTO catalog_records(table_id, search_values)
    SELECT ?, search_values FROM catalog_records WHERE id = ? AND table_id = ?`);
  const scalarKeys = source.fields.filter(field => field.type !== 'files').map(columnKey);
  const destination = ['id', ...scalarKeys.map(key => fieldKeys.get(key))];
  // Copy stored SQL values directly, including embedded NULs and older rows with now-required empty fields.
  const insertValues = db.prepare(`INSERT INTO ${physicalName(copy.id)}(${destination.join(', ')})
    SELECT ${['?', ...scalarKeys].join(', ')} FROM ${physicalName(source.id)} WHERE id = ?`);
  let nextFile = 0;
  /** @param {number} id */
  function copyRow(id) {
    const inserted = insertRecord.run(copy.id, id, source.id);
    const newId = Number(inserted.lastInsertRowid);
    if (!inserted.changes || !insertValues.run(newId, id).changes) {
      throw new CatalogError('Запись не найдена в выбранном разделе.');
    }
    for (let file = files[nextFile]; file?.recordId === id; file = files[++nextFile]) {
      const fileId = copies.get(file.id);
      const fieldKey = fieldKeys.get(file.fieldKey);
      if (!fileId || !fieldKey) throw new CatalogError('Вложения раздела изменились. Повторите копирование.');
      insertFile.run(fileId, newId, fieldKey, file.position, file.name, file.size);
    }
    return newId;
  }
  return { fieldKeys, copyRow };
}

/**
 * @param {DatabaseSync} db
 * @param {Projection} source
 * @param {Projection} copy
 * @param {GetFileCopies} [getFileCopies]
 */
export function copyTableData(db, source, copy, getFileCopies) {
  const { fieldKeys, copyRow } = prepareRecordCopy(db, source, copy, getFileCopies);
  const keyMap = JSON.stringify(Object.fromEntries(fieldKeys));
  db.prepare(`INSERT INTO catalog_column_widths(table_id, field_key, width)
    SELECT ?, m.value, w.width FROM catalog_column_widths w JOIN json_each(?) m ON m.key = w.field_key
    WHERE w.table_id = ?`).run(copy.id, keyMap, source.id);
  db.prepare(`INSERT INTO catalog_table_sorts(table_id, field_key, direction)
    SELECT ?, m.value, s.direction FROM catalog_table_sorts s JOIN json_each(?) m ON m.key = s.field_key
    WHERE s.table_id = ?`).run(copy.id, keyMap, source.id);
  for (const { id } of rowsForUpdate(db, physicalName(source.id), [])) {
    copyRow(id);
  }
}
