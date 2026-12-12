import ExcelJS from 'exceljs';
import { CatalogError } from '../../shared/catalogError.js';
import { cellValue } from '../catalog/cellValues.js';

/** @import { Cell, FieldType } from '../../shared/catalogTypes' */
/** @import { ImportField } from '../catalog/cellValues.js' */
/** @import { OriginalValues } from './sourceValues.js' */

const ERROR_OPTION_LIMIT = 6;
const datetimeExample = 'Введите дату и время с точностью до минуты, например 31.12.2026 14:30.';
/** @type {Partial<Record<FieldType, string>>} */
const examples = {
  date: 'Введите дату, например 31.12.2026.',
  datetime: datetimeExample,
  month: 'Введите месяц и год, например 12.2026.',
  checkbox: 'Используйте Да/Нет, 1/0 или TRUE/FALSE.',
};

// Use the cached result directly. ExcelJS cell.value omits a formula result of 0 or false.
/** @param {ExcelJS.Cell | undefined} cell @param {OriginalValues} originals @returns {ExcelJS.CellValue} */
export function excelValue(cell, originals) {
  if (!cell) return null;
  if (cell.type === ExcelJS.ValueType.Merge) return null; // only the top-left cell owns a value
  const original = originals?.get(cell);
  if (original instanceof CatalogError) throw original;
  if (original !== undefined) return original;
  if (cell.type === ExcelJS.ValueType.Formula) {
    if (cell.result == null) throw new CatalogError('У формулы нет сохранённого результата. Пересчитайте и сохраните книгу в Excel.');
    return cell.result;
  }
  const value = cell.value;
  if (value && typeof value === 'object') {
    if ('richText' in value) return value.richText.map(run => run.text).join('');
    if ('hyperlink' in value && value.hyperlink) return value.text;
  }
  return value;
}

/** @param {ExcelJS.CellValue} value */
export function isEmpty(value) {
  return value == null || (typeof value === 'string' && !value.trim());
}

/** @param {ImportField} field @param {Date} date @param {boolean} serial1900 */
function calendarInput(field, date, serial1900) {
  const time = date.getTime();
  if (!Number.isFinite(time)) throw new CatalogError('Некорректная дата Excel.');
  // ExcelJS uses a continuous calendar. Excel's 1900 system inserts a fictitious leap day at serial 60.
  if (serial1900 && time < Date.UTC(1900, 2, 1)) {
    if (time >= Date.UTC(1900, 1, 28)) throw new CatalogError('29 февраля 1900 года не существует. Исправьте дату в книге.');
    date = new Date(time + 86_400_000);
  }
  const iso = date.toISOString();
  const midnight = iso.endsWith('T00:00:00.000Z');
  switch (field.type) {
    case 'date':
      if (!midnight) throw new CatalogError('Укажите дату без времени или выберите для поля тип «Дата и время».');
      return iso.slice(0, 10);
    case 'datetime':
      if (!iso.endsWith(':00.000Z')) throw new CatalogError(datetimeExample);
      return iso.slice(0, 16);
    case 'month':
      if (!midnight || date.getUTCDate() !== 1) {
        throw new CatalogError('Для месяца укажите первое число без времени или текст в формате ММ.ГГГГ.');
      }
      return iso.slice(0, 7);
    case 'text':
      return midnight ? iso.slice(0, 10) : iso.slice(0, -1);
    default:
      throw new CatalogError('В ячейке дата Excel. Укажите значение, соответствующее типу поля.');
  }
}

/**
 * @param {ImportField} field
 * @param {ExcelJS.CellValue} value
 * @param {ExcelJS.Cell | undefined} cell
 * @param {boolean} date1904
 * @param {OriginalValues} originals
 * @returns {Cell}
 */
export function importCell(field, value, cell, date1904, originals) {
  if (value && typeof value === 'object' && 'error' in value) {
    throw new CatalogError(`В ячейке ошибка Excel ${value.error}. Исправьте значение в книге.`);
  }
  if (field.type === 'files') {
    if (!isEmpty(value)) throw new CatalogError('Оставьте ячейку пустой и прикрепите файлы в карточке записи.');
    if (field.required) throw new CatalogError('Для обязательного файлового поля нужны вложения. Добавьте запись вручную.');
    return [];
  }
  // Literal ISO dates never use Excel's 1900 serial date correction.
  if (value instanceof Date) value = calendarInput(field, value, !date1904 && !(cell && originals?.has(cell)));
  // Identifiers and list options can both use the displayed leading zeros of an Excel code.
  if ((field.type === 'text' || field.type === 'select') && typeof value === 'number'
      && Number.isSafeInteger(value) && value >= 0 && cell && /^0+$/.test(cell.numFmt)) {
    value = String(value).padStart(cell.numFmt.length, '0');
  }
  try {
    return cellValue(field, value);
  } catch (error) {
    if (!(error instanceof CatalogError) || isEmpty(value)) throw error;
    if (field.type === 'select') {
      const options = field.options.slice(0, ERROR_OPTION_LIMIT).map(option => '«' + option + '»').join(', ');
      const more = field.options.length > ERROR_OPTION_LIMIT ? '…' : '.';
      throw new CatalogError('Допустимые значения — ' + options + more);
    }
    throw new CatalogError(examples[field.type] ?? error.message);
  }
}
