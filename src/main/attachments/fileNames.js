import { CatalogError } from '../../shared/catalogError.js';

export const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const uuid = new RegExp('^' + uuidPattern + '$');
const reservedWindowsName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function isAttachmentId(id) {
  return typeof id === 'string' && uuid.test(id);
}

export function requireId(id) {
  if (!isAttachmentId(id)) throw new CatalogError('Некорректный идентификатор вложения.');
  return id;
}

export function isValidWindowsName(name) {
  return Boolean(name) && !reservedWindowsName.test(name) && !/[<>:"|?*\\/\x00-\x1f]|[. ]$/.test(name);
}
