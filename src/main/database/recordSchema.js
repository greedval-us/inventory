import { CatalogError } from '../../shared/catalogError.js';
import { positiveId } from '../catalog/schema.js';
import { columnKey } from '../catalog/storedRows.js';

export const SQL_TYPES = Object.freeze({
  text: 'TEXT', date: 'TEXT', datetime: 'TEXT', month: 'TEXT', select: 'TEXT', number: 'REAL', checkbox: 'INTEGER', color: 'TEXT',
});

export function physicalName(id) {
  return `inventory_${positiveId(id)}`;
}

export function checkRecordTables(db) {
  // Check only the schema, never scan records or interpolate identifiers from the file.
  const describe = db.prepare('SELECT name, type, pk FROM pragma_table_info(?)');
  for (const { id, fields } of db.prepare('SELECT id, fields FROM catalog_tables').iterate()) {
    const columns = new Map(describe.all(physicalName(id)).map(column => [column.name, column]));
    const primary = columns.get('id');
    const definitions = JSON.parse(fields);
    const damaged = () => new CatalogError(`Нарушена структура раздела №${id}. Выберите исправную копию базы.`);
    if (primary?.type !== 'INTEGER' || primary.pk !== 1
      || !Array.isArray(definitions) || !definitions.length) throw damaged();
    const keys = new Set();
    for (const field of definitions) {
      const key = columnKey(field);
      if (keys.has(key)) throw damaged();
      keys.add(key);
      // Files live in catalog_attachments. A files-only section still has its own table with an id.
      if (field.type === 'files') continue;
      if (typeof field.type !== 'string' || !Object.hasOwn(SQL_TYPES, field.type)
        || columns.get(key)?.type !== SQL_TYPES[field.type]) throw damaged();
    }
  }
}
