import { CatalogError } from '../../shared/catalogError.js';

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Both SQLite drivers expose untyped columns. Check the selected value before using it.
/** @param {unknown} value */
export function dbNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CatalogError('Некорректное числовое значение в базе данных.');
  }
  return value;
}

/** @param {unknown} value */
export function dbString(value) {
  if (typeof value !== 'string') throw new CatalogError('Некорректное текстовое значение в базе данных.');
  return value;
}
