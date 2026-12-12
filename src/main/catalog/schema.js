import { CatalogError } from '../../shared/catalogError.js';
import { FIELD_TYPE_LABELS, normalizeLabel } from '../../shared/catalogFields.js';
import { attachmentKind } from '../../shared/attachmentKinds.js';

/** @import { FieldDefinition, TableField } from '../../shared/catalogTypes' */

/** @param {unknown} id */
export function positiveId(id) {
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) throw new CatalogError('Некорректный идентификатор.');
  return id;
}

/**
 * @param {unknown} value
 * @param {string} description
 */
export function label(value, description) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new CatalogError(`Укажите ${description}.`);
  }
  return value.trim();
}

/**
 * @param {unknown} value
 * @param {string} description
 */
export function optionalText(value, description) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.includes('\0')) throw new CatalogError(`Укажите ${description}.`);
  return value.trim();
}

/**
 * @param {unknown[]} values
 * @param {string} description
 */
function uniqueLabels(values, description) {
  /** @type {Set<string>} */
  const seen = new Set();
  return Array.from(values, value => {
    const name = label(value, description);
    const key = normalizeLabel(name);
    if (seen.has(key)) throw new CatalogError(`Повторяется ${description} «${name}».`);
    seen.add(key);
    return name;
  });
}

/**
 * @param {string[]} previous
 * @param {string[]} options
 * @param {(string | null)[] | undefined} sources
 */
function optionChanges(previous, options, sources) {
  const remaining = new Set(previous);
  /** @type {Map<string, string | null>} */
  const changes = new Map();
  if (sources !== undefined && (!Array.isArray(sources) || sources.length !== options.length)) {
    throw new CatalogError('Не удалось сопоставить варианты списка. Откройте настройки раздела заново.');
  }
  for (const [index, name] of options.entries()) {
    const old = sources === undefined ? (remaining.has(name) ? name : null) : sources[index];
    if (old === null) continue;
    if (old === undefined || !remaining.delete(old)) throw new CatalogError('Неизвестный или повторяющийся исходный вариант списка.');
    if (old !== name) changes.set(old, name);
  }
  for (const deleted of remaining) changes.set(deleted, null);
  return changes;
}

/**
 * @param {FieldDefinition[]} definitions
 * @param {TableField[] | null} [previousFields]
 * @param {number} [lastFieldId]
 */
export function defineFields(definitions, previousFields = null, lastFieldId = 0) {
  if (!Array.isArray(definitions) || definitions.length === 0) {
    throw new CatalogError('Добавьте хотя бы один столбец.');
  }
  // SQLite allows 2000 columns by default. The first column stores the record ID.
  if (definitions.length > 1999) throw new CatalogError('SQLite поддерживает до 1999 пользовательских столбцов в разделе.');
  const labels = uniqueLabels(definitions.map(field => field?.label), 'название столбца');
  const existing = new Map(previousFields?.map(field => [field.key, field]));
  /** @type {Map<string, ReturnType<typeof optionChanges>>} */
  const changedOptions = new Map();
  /** @type {TableField[]} */
  const fields = labels.map((name, index) => {
    const inputField = definitions[index];
    if (!inputField) throw new CatalogError('Укажите название столбца.');
    const type = inputField.type;
    if (typeof type !== 'string' || !Object.hasOwn(FIELD_TYPE_LABELS, type)) {
      throw new CatalogError(`Выберите тип столбца «${name}».`);
    }
    /** @type {TableField | undefined} */
    let previous;
    if (previousFields !== null && inputField.key !== undefined) {
      previous = existing.get(inputField.key);
      if (!existing.delete(inputField.key)) throw new CatalogError('Неизвестный или повторяющийся столбец. Откройте настройки раздела заново.');
    }
    const key = previous?.key ?? `f_${++lastFieldId}`;
    if (inputField.required !== undefined && typeof inputField.required !== 'boolean') {
      throw new CatalogError('Укажите признак обязательного поля.');
    }
    const hint = optionalText(inputField.hint, 'текст подсказки');
    const details = { ...(inputField.required && { required: true }), ...(hint && { hint }) };
    if (type === 'files') {
      const kind = inputField.fileKind === undefined ? previous?.fileKind ?? 'any' : inputField.fileKind;
      if (!attachmentKind(kind)) throw new CatalogError(`Выберите допустимые файлы для столбца «${name}».`);
      return { key, label: name, type, fileKind: kind, ...details };
    }
    if (type === 'select') {
      const collecting = previous !== undefined && previous.type !== 'select' && previous.type !== 'files';
      const options = collecting && inputField.options === undefined ? [] : inputField.options;
      if (!Array.isArray(options) || (!collecting && options.length === 0)) {
        throw new CatalogError(`Укажите варианты для столбца «${name}».`);
      }
      const choices = uniqueLabels(options, 'значение списка');
      const changes = optionChanges(previous?.options ?? [], choices, inputField.optionSources);
      if (changes.size) changedOptions.set(key, changes);
      return { key, label: name, type, ...details, options: choices };
    }
    return { key, label: name, type, ...details };
  });
  return { fields, lastFieldId, changedOptions };
}
