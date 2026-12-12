import { CatalogError } from '../../shared/catalogError.js';
import { formatCellValue, normalizeLabel } from '../../shared/catalogFields.js';
import { normalizeHexColor } from '../../shared/colors.js';

/** @import { Cell, FieldDefinition, TableField, Values } from '../../shared/catalogTypes' */
/** @typedef {{ optionIndex?: ReadonlyMap<string, string> }} OptionLookup */
/** @typedef {TableField & OptionLookup} ImportField */

/** @param {unknown} value */
function parseDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    value = value.toISOString().slice(0, 10);
  }
  if (typeof value !== 'string') return null;
  const parts = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  const iso = parts ? `${parts[3]}-${parts[2]}-${parts[1]}` : value;
  if (!/^\d{4}-\d\d-\d\d$/.test(iso)) return null;
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/** @param {unknown} value */
function parseDateTime(value) {
  if (typeof value !== 'string') return null;
  const match = /^(.+)[T ]((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) return null;
  const day = parseDate(match[1]);
  return day ? day + 'T' + match[2] : null;
}

/** @param {unknown} value */
function parseMonth(value) {
  if (typeof value !== 'string') return null;
  const iso = value.replace(/^(\d{2})\.(\d{4})$/, '$2-$1');
  return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(iso) ? iso : null;
}

// Compare significant digits and powers of ten, ignoring commas, padding and exponent notation.
/** @param {number | string | bigint} value */
function decimalIdentity(value) {
  const [mantissa = '', exponent = '0'] = String(value).toLowerCase().replace(',', '.').split('e');
  const [whole = '', fraction = ''] = mantissa.replace(/^[+-]/, '').split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  const power = Number(exponent) - fraction.length + digits.length - significant.length;
  return (mantissa.startsWith('-') ? '-' : '') + significant + 'e' + power;
}

/** @param {Pick<FieldDefinition, 'label'>} field @param {unknown} value */
function parseNumber(field, value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    throw new CatalogError('Введите число в поле «' + field.label + '», например 12,5.');
  }
  const number = Number(value.replace(',', '.'));
  const decimal = decimalIdentity(value);
  // A rounded integer can print as the input decimal while storing a different integer.
  const largeInteger = Number.isInteger(number) && !Number.isSafeInteger(number);
  if (!Number.isFinite(number) || decimal !== decimalIdentity(number)
    || (largeInteger && decimal !== decimalIdentity(BigInt(number)))) {
    throw new CatalogError('Число в поле «' + field.label + '» нельзя сохранить без потери точности. Для точной записи выберите тип «Текст».');
  }
  return number;
}

// Build a separate index for each list in a batch. Keep the persisted field definitions unchanged.
/** @param {TableField[]} fields @returns {ImportField[]} */
export function prepareImportFields(fields) {
  return fields.map(field => {
    if (field.type !== 'select') return field;
    /** @type {Map<string, string>} */
    const optionIndex = new Map();
    for (const option of field.options) optionIndex.set(normalizeLabel(option), option);
    return { ...field, optionIndex };
  });
}

/**
 * @param {FieldDefinition & OptionLookup} field
 * @param {unknown} raw
 * @returns {string | number | boolean | null}
 */
export function cellValue(field, raw) {
  const value = typeof raw === 'string' ? raw.trim() : raw;
  if (value == null || value === '') {
    if (field.required) throw new CatalogError(`Заполните обязательное поле «${field.label}».`);
    return null;
  }
  switch (field.type) {
    case 'text':
      if (['string', 'boolean', 'number'].includes(typeof raw)) return String(raw);
      break;
    case 'color': {
      const color = normalizeHexColor(value);
      if (color !== null) return color;
      throw new CatalogError(`Укажите цвет в формате #RRGGBB в столбце «${field.label}».`);
    }
    case 'date': {
      const date = parseDate(value);
      if (date !== null) return date;
      break;
    }
    case 'datetime': {
      const datetime = parseDateTime(value);
      if (datetime !== null) return datetime;
      break;
    }
    case 'month': {
      const month = parseMonth(value);
      if (month !== null) return month;
      break;
    }
    case 'number':
      return parseNumber(field, value);
    case 'checkbox': {
      if (typeof value === 'boolean') return value;
      const token = String(value).toLowerCase();
      if (['1', 'да', 'true'].includes(token)) return true;
      if (['0', 'нет', 'false'].includes(token)) return false;
      break;
    }
    case 'select': {
      const key = normalizeLabel(String(value));
      const option = field.optionIndex ? field.optionIndex.get(key) : field.options.find(item => normalizeLabel(item) === key);
      if (option !== undefined) return option;
      break;
    }
  }
  throw new CatalogError(`Недопустимое значение в столбце «${field.label}».`);
}

/** @param {TableField} field @param {Cell} value */
function searchText(field, value) {
  if (value === null) return '';
  if (field.type === 'number') return String(value) + ' ' + String(value).replace('.', ',');
  const formatted = formatCellValue(field.type, value);
  // Calendar fields are searchable by either the stored ISO value or its displayed form.
  if (typeof value === 'string' && value !== formatted) return normalizeLabel(value + ' ' + formatted);
  return normalizeLabel(formatted);
}

/** @param {TableField[]} fields @param {Values} values */
export function recordSearch(fields, values) {
  /** @type {Record<string, string>} */
  const search = Object.create(null);
  for (const field of fields) {
    search[normalizeLabel(field.label)] = searchText(field, values[field.key] ?? null);
  }
  return JSON.stringify(search);
}
