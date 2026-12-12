import { CatalogError } from '../../shared/catalogError.js';
import { positiveId } from '../catalog/schema.js';
import { columnKey } from '../catalog/storedRows.js';
import { attachmentKind } from '../../shared/attachmentKinds.js';
import { dbString, dbNumber, isObject } from './values.js';
/** @import { TableField } from '../../shared/catalogTypes' */

export const SQL_TYPES = Object.freeze({
  text: 'TEXT', date: 'TEXT', datetime: 'TEXT', month: 'TEXT', select: 'TEXT', number: 'REAL', checkbox: 'INTEGER', color: 'TEXT',
});

/** @param {number} id */
export function physicalName(id) {
  return `inventory_${positiveId(id)}`;
}

/** @param {unknown} field @returns {field is TableField} */
function isStoredField(field) {
  if (!isObject(field) || typeof field.key !== 'string' || typeof field.type !== 'string'
    || typeof field.label !== 'string' || !field.label.trim()
    || (field.required !== undefined && typeof field.required !== 'boolean')
    || (field.hint !== undefined && typeof field.hint !== 'string')) return false;
  if (field.type === 'files') return Boolean(attachmentKind(field.fileKind)) && field.options === undefined;
  if (field.fileKind !== undefined) return false;
  if (field.type === 'select') {
    return Array.isArray(field.options) && field.options.length > 0
      && field.options.every(isStoredOption);
  }
  return Object.hasOwn(SQL_TYPES, field.type) && field.options === undefined;
}

/** @param {unknown} value */
function isStoredOption(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** @param {unknown} value @returns {TableField[]} */
export function decodeFields(value) {
  /** @type {unknown} */
  const fields = JSON.parse(dbString(value));
  if (!Array.isArray(fields) || !fields.length || !fields.every(isStoredField)) {
    throw new CatalogError('Нарушено описание полей раздела. Выберите исправную копию базы.');
  }
  return fields;
}

/** @param {import('node:sqlite').DatabaseSync} db */
export function checkRecordTables(db) {
  // Check only the schema, never scan records or interpolate identifiers from the file.
  const describe = db.prepare('SELECT name, type, pk FROM pragma_table_info(?)');
  for (const { id, fields } of db.prepare('SELECT id, fields FROM catalog_tables').iterate()) {
    const columns = new Map(describe.all(physicalName(dbNumber(id))).map(column => [column.name, column]));
    const primary = columns.get('id');
    const definitions = decodeFields(fields);
    const damaged = () => new CatalogError(`Нарушена структура раздела №${id}. Выберите исправную копию базы.`);
    if (primary?.type !== 'INTEGER' || primary.pk !== 1) throw damaged();
    /** @type {Set<string>} */
    const keys = new Set();
    for (const field of definitions) {
      const key = columnKey(field);
      if (keys.has(key)) throw damaged();
      keys.add(key);
      // Files live in catalog_attachments. A files-only section still has its own table with an id.
      if (field.type === 'files') continue;
      if (columns.get(key)?.type !== SQL_TYPES[field.type]) throw damaged();
    }
  }
}
