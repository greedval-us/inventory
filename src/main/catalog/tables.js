import { isDeepStrictEqual } from 'node:util';
import { CatalogError } from '../../shared/catalogError.js';
import { normalizeLabel } from '../../shared/catalogFields.js';
import { decodeFields } from '../database/recordSchema.js';
import { dbNumber, dbString } from '../database/values.js';
import { defineFields, label, optionalText, positiveId } from './schema.js';
import { previewStoredOptions } from './fieldConversion.js';
import { requireCollection } from './collections.js';
import { applyFieldChanges, createRecordTable, physicalName } from './tableStorage.js';
import { copyTableData } from './copyTableData.js';
import { placeRelative } from './navigationOrder.js';

/** @import { DatabaseSync, SQLOutputValue } from 'node:sqlite' */
/** @import { TableSchema } from '../../shared/catalogTypes' */
/** @import { TableInput } from '../../shared/inventoryApi' */
/** @import { CatalogInput, GetFileCopies, Projection } from './types' */

const selectTable = 'SELECT id, name, description, fields, collection_id, position FROM catalog_tables';

/**
 * @param {Record<string, SQLOutputValue>} row
 * @returns {TableSchema}
 */
function readTable(row) {
  return {
    id: dbNumber(row.id), name: dbString(row.name), description: dbString(row.description),
    fields: decodeFields(row.fields), collectionId: row.collection_id === null ? null : dbNumber(row.collection_id),
  };
}

/** @param {DatabaseSync} db */
export function listTables(db) {
  return db.prepare(selectTable + ' ORDER BY position, id').all().map(readTable);
}

/**
 * @param {DatabaseSync} db
 * @param {number | null} [collectionId]
 */
export function listSearchTables(db, collectionId = null) {
  const rows = collectionId === null
    ? db.prepare(selectTable + ' ORDER BY id').all()
    : db.prepare(selectTable + ' WHERE collection_id = ? ORDER BY id').all(collectionId);
  return rows.map(readTable);
}

/**
 * @param {DatabaseSync} db
 * @param {number} id
 */
function tableRow(db, id) {
  const row = db.prepare(selectTable + ' WHERE id = ?').get(positiveId(id));
  if (!row) throw new CatalogError('Раздел не найден.');
  return row;
}

/**
 * @param {DatabaseSync} db
 * @param {number} id
 */
export function getTable(db, id) {
  return readTable(tableRow(db, id));
}

/**
 * @param {Projection} table
 * @param {string} key
 */
export function getTableField(table, key) {
  const field = table.fields.find(field => field.key === key);
  if (!field) throw new CatalogError('Столбец не найден в выбранном разделе.');
  return field;
}

/**
 * @param {DatabaseSync} db
 * @param {{ tableId: number, fieldKey: string, recordId?: number | null }} input
 */
export function getFileField(db, input) {
  const table = getTable(db, input?.tableId);
  const field = getTableField(table, input.fieldKey);
  if (field.type !== 'files') throw new CatalogError('Выберите поле для вложений.');
  if (input.recordId != null && !db.prepare('SELECT 1 FROM catalog_records WHERE table_id = ? AND id = ?')
    .get(table.id, positiveId(input.recordId))) throw new CatalogError('Запись не найдена в выбранном разделе.');
  return field;
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'previewFieldOptions'>} input
 */
export function previewFieldOptions(db, input) {
  const table = getTable(db, input?.tableId);
  const field = getTableField(table, input.fieldKey);
  return previewStoredOptions(db, physicalName(table.id), field);
}

/**
 * @param {DatabaseSync} db
 * @param {string} name
 * @param {number | null} [id]
 */
function sectionNameKey(db, name, id = null) {
  const nameKey = normalizeLabel(name);
  if (db.prepare('SELECT 1 FROM catalog_tables WHERE name_key = ? AND id IS NOT ?').get(nameKey, id)) {
    throw new CatalogError(`Раздел «${name}» уже существует.`);
  }
  return nameKey;
}

/**
 * @param {DatabaseSync} db
 * @param {TableInput} definition
 */
function defineTable(db, definition) {
  const name = label(definition?.name, 'название раздела');
  const description = optionalText(definition.description, 'текст описания раздела');
  const { fields, lastFieldId } = defineFields(definition.fields);
  const nameKey = sectionNameKey(db, name);
  const collectionId = definition.collectionId == null ? null : requireCollection(db, definition.collectionId);
  return { name, description, fields, lastFieldId, nameKey, collectionId };
}

/**
 * @param {DatabaseSync} db
 * @param {ReturnType<typeof defineTable>} definition
 * @returns {TableSchema}
 */
function insertDefinedTable(db, { name, description, fields, lastFieldId, nameKey, collectionId }) {
  const row = db.prepare('UPDATE catalog_table_sequence SET last_id = last_id + 1 WHERE singleton = 1 RETURNING last_id AS id').get();
  const id = positiveId(row?.id);
  db.prepare(`INSERT INTO catalog_tables(id, name, name_key, description, fields, collection_id, last_field_id, position)
    SELECT ?, ?, ?, ?, ?, ?, ?, COALESCE(MAX(position), 0) + 1 FROM catalog_tables`)
    .run(id, name, nameKey, description, JSON.stringify(fields), collectionId, lastFieldId);
  createRecordTable(db, physicalName(id), fields);
  return { id, name, description, fields, collectionId };
}

/**
 * @param {DatabaseSync} db
 * @param {TableInput} definition
 */
export function insertTable(db, definition) {
  return insertDefinedTable(db, defineTable(db, definition));
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'copyTableStructure'>} input
 */
export function prepareTableCopy(db, input) {
  const source = getTable(db, input?.sourceId);
  if (input.includeRecords !== undefined && typeof input.includeRecords !== 'boolean') {
    throw new CatalogError('Выберите способ копирования раздела.');
  }
  const definition = defineTable(db, {
    name: input.name,
    description: input.description === undefined ? source.description : input.description,
    fields: source.fields,
    collectionId: input.collectionId === undefined ? source.collectionId : input.collectionId,
  });
  return { source, definition };
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'copyTableStructure'>} input
 * @param {GetFileCopies} [getFileCopies]
 */
export function copyTableStructure(db, input, getFileCopies) {
  const { source, definition } = prepareTableCopy(db, input);
  const copy = insertDefinedTable(db, definition);
  if (input.includeRecords) copyTableData(db, source, copy, getFileCopies);
  return copy;
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'updateTable'>} input
 */
export function updateTable(db, input) {
  const table = getTable(db, input?.id);
  const name = input.name === undefined ? table.name : label(input.name, 'название раздела');
  const description = input.description === undefined ? table.description : optionalText(input.description, 'текст описания раздела');
  const nameKey = sectionNameKey(db, name, table.id);
  const collectionId = input.collectionId === undefined ? table.collectionId : input.collectionId;
  if (collectionId !== null) requireCollection(db, collectionId);
  if (input.fields !== undefined) {
    if (input.expectedFields !== undefined && !isDeepStrictEqual(input.expectedFields, table.fields)) {
      throw new CatalogError('Поля раздела уже изменились. Откройте настройки заново.');
    }
    const row = db.prepare('SELECT last_field_id FROM catalog_tables WHERE id = ?').get(table.id);
    const { fields, lastFieldId, changedOptions } = defineFields(input.fields, table.fields, dbNumber(row?.last_field_id));
    applyFieldChanges(db, table, fields, changedOptions);
    db.prepare('UPDATE catalog_tables SET fields = ?, last_field_id = ? WHERE id = ?')
      .run(JSON.stringify(fields), lastFieldId, table.id);
    table.fields = fields;
  }
  db.prepare('UPDATE catalog_tables SET name = ?, name_key = ?, description = ?, collection_id = ? WHERE id = ?')
    .run(name, nameKey, description, collectionId, table.id);
  return { ...table, name, description, collectionId };
}

/** @param {Record<string, SQLOutputValue>} row */
function orderedItem(row) {
  return { id: dbNumber(row.id), position: dbNumber(row.position) };
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'moveTable'>} input
 */
export function moveTable(db, input) {
  const row = tableRow(db, input?.id);
  const table = readTable(row);
  const collectionId = input.collectionId === null ? null : requireCollection(db, input.collectionId);
  if (input.anchorId !== undefined || input.placement !== undefined) {
    const anchor = tableRow(db, input.anchorId);
    if (anchor.collection_id !== collectionId) throw new CatalogError('Целевой раздел не входит в выбранную коллекцию.');
    placeRelative(db, 'catalog_tables', orderedItem(row), orderedItem(anchor), input.placement);
  } else if (table.collectionId !== collectionId) {
    const last = db.prepare('SELECT id, position FROM catalog_tables WHERE collection_id IS ? ORDER BY position DESC, id DESC LIMIT 1').get(collectionId);
    if (last) placeRelative(db, 'catalog_tables', orderedItem(row), orderedItem(last), 'after');
  }
  db.prepare('UPDATE catalog_tables SET collection_id = ? WHERE id = ?').run(collectionId, table.id);
  return { ...table, collectionId };
}

/**
 * @param {DatabaseSync} db
 * @param {CatalogInput<'deleteTable'>} input
 */
export function deleteTable(db, input) {
  const { id } = getTable(db, input?.id);
  db.exec(`DROP TABLE ${physicalName(id)}`);
  db.prepare('DELETE FROM catalog_records WHERE table_id = ?').run(id);
  db.prepare('DELETE FROM catalog_tables WHERE id = ?').run(id);
  return { id };
}
