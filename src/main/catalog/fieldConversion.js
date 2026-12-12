import { CatalogError } from '../../shared/catalogError.js';
import { formatCellValue, normalizeLabel } from '../../shared/catalogFields.js';
import { cellValue } from './cellValues.js';
import { rowsForUpdate, storedRows } from './storedRows.js';

/** @import { DatabaseSync } from 'node:sqlite' */
/** @import { Cell, FieldType, TableField } from '../../shared/catalogTypes' */
/** @typedef {Map<string, string>} Options */
/** @typedef {{ source: TableField, target: TableField, changed: boolean, options: Options | null }} Column */

const PREVIEW_OPTION_LIMIT = 8;

/** @param {TableField} field @param {unknown} raw @param {number} id */
function conversionError(field, raw, id) {
  const value = String(raw).replaceAll('\0', '␀');
  return new CatalogError(`В записи №${id} значение «${value}» поля «${field.label}» нельзя преобразовать в выбранный тип.`);
}

/** @param {Options} options @param {string} name */
function addOption(options, name) {
  const key = normalizeLabel(name);
  const existing = options.get(key);
  if (existing !== undefined) return existing;
  options.set(key, name);
  return name;
}

/**
 * @param {TableField} source
 * @param {TableField} target
 * @param {Cell} raw
 * @param {number} id
 * @param {Options} options
 */
function storedOption(source, target, raw, id, options) {
  if (raw === null) return null;
  const name = formatCellValue(source.type, raw).trim();
  if (!name) return null;
  if (name.includes('\0')) throw conversionError(target, raw, id);
  return addOption(options, name);
}

/** @param {DatabaseSync} db @param {string} name @param {TableField} field */
export function previewStoredOptions(db, name, field) {
  /** @type {Options} */
  const choices = new Map();
  for (const row of storedRows(db, name, [field])) storedOption(field, field, row[field.key] ?? null, row.id, choices);
  /** @type {string[]} */
  const options = [];
  for (const choice of choices.values()) {
    options.push(choice);
    if (options.length === PREVIEW_OPTION_LIMIT) break;
  }
  return { options, total: choices.size };
}

/** @param {FieldType} from @param {FieldType} to @param {string | number} raw */
function temporalInput(from, to, raw) {
  if (typeof raw !== 'string') return raw;
  if (from === 'month') {
    if (to === 'date') return raw + '-01';
    if (to === 'datetime') return raw + '-01T00:00';
  }
  if (from === 'date' && to === 'datetime') return raw + 'T00:00';
  if (from === 'datetime' && to === 'date' && raw.endsWith('T00:00')) return raw.slice(0, 10);
  if (to === 'month' && ((from === 'date' && raw.endsWith('-01')) || (from === 'datetime' && raw.endsWith('-01T00:00')))) {
    return raw.slice(0, 7);
  }
  return raw;
}

/** @param {Column} column @param {string | number | null} raw @param {number} id */
function convertedValue(column, raw, id) {
  const { source, target, options } = column;
  if (raw === null || (typeof raw === 'string' && !raw.trim())) return null;
  if (options) return storedOption(source, target, raw, id, options);
  if (target.type === 'text') return formatCellValue(source.type, raw);
  const input = temporalInput(source.type, target.type, raw);
  /** @type {ReturnType<typeof cellValue>} */
  let result;
  try {
    result = cellValue(target, input);
  } catch (error) {
    if (error instanceof CatalogError) throw conversionError(target, raw, id);
    throw error;
  }
  return typeof result === 'boolean' ? Number(result) : result;
}

/**
 * @param {DatabaseSync} db
 * @param {string} from
 * @param {string} to
 * @param {ReadonlyMap<string, TableField>} previous
 * @param {TableField[]} retainedFields
 */
export function copyConvertedRows(db, from, to, previous, retainedFields) {
  /** @type {Column[]} */
  const retained = retainedFields.map(target => {
    const source = previous.get(target.key);
    if (!source) throw new CatalogError('Не найден исходный столбец раздела.');
    const changed = source.type !== target.type;
    return { source, target, changed, options: changed && target.type === 'select' ? new Map() : null };
  });
  const keys = retained.map(({ target }) => target.key);
  const insert = db.prepare(`INSERT INTO ${to}(id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`);
  for (const row of rowsForUpdate(db, from, retained.map(column => column.source))) {
    const values = retained.map(column => {
      const raw = row[column.target.key];
      if (raw !== null && typeof raw !== 'string' && typeof raw !== 'number') {
        throw conversionError(column.target, raw, row.id);
      }
      return column.changed ? convertedValue(column, raw, row.id) : raw;
    });
    insert.run(row.id, ...values);
  }
  for (const { target, options } of retained) {
    if (!options || target.type !== 'select') continue;
    for (const manual of target.options) addOption(options, manual);
    if (!options.size) throw new CatalogError(`Добавьте хотя бы один вариант списка для пустого поля «${target.label}».`);
    target.options = Array.from(options.values());
  }
}
