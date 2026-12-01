import { CatalogError } from '../../shared/catalogError.js';
import { tableAttachments } from './attachments.js';
import { columnKey, rowsForUpdate } from './storedRows.js';
import { physicalName } from './tableStorage.js';

export function prepareRecordCopy(db, source, copy, getFileCopies, recordId) {
  const fieldKeys = new Map(source.fields.map((field, i) => [columnKey(field), columnKey(copy.fields[i])]));
  const files = tableAttachments(db, source.id, recordId);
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
  function copyRow(id) {
    const inserted = insertRecord.run(copy.id, id, source.id);
    const newId = Number(inserted.lastInsertRowid);
    if (!inserted.changes || !insertValues.run(newId, id).changes) {
      throw new CatalogError('Запись не найдена в выбранном разделе.');
    }
    while (files[nextFile]?.recordId === id) {
      const file = files[nextFile++];
      insertFile.run(copies.get(file.id), newId, fieldKeys.get(file.fieldKey), file.position, file.name, file.size);
    }
    return newId;
  }
  return { fieldKeys, copyRow };
}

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
