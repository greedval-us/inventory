/** @import { AttachmentDraft, AttachmentDrafts } from './types' */
/** @import { Attachment, RegistryRow } from '../../shared/catalogTypes' */
import { CatalogError } from '../../shared/catalogError.js';
import { requireId } from './fileNames.js';
import { checkedBlob, openFolder, readState } from './storageFiles.js';
import { removeDraft } from './cleanup.js';

/** @param {Attachment} file @returns {Attachment} */
export function publicFile({ id, name, size }) { return { id, name, size }; }

/**
 * @param {import('../database/types').DatabaseHandle} database
 * @returns {AttachmentDrafts}
 */
export function createAttachmentDrafts(database) {
  /** @type {Map<string, AttachmentDraft>} */
  const pending = new Map();
  /** @type {AttachmentDrafts['resolve']} */
  function resolve(id, { tableId, fieldKey, recordId }) {
    const item = pending.get(id);
    if (!item || item.tableId !== tableId || item.fieldKey !== fieldKey || item.recordId !== (recordId ?? null)
      || item.state.id !== readState(database)?.id) return null;
    checkedBlob(openFolder(item.state), item);
    return publicFile(item);
  }

  /** @param {string} id @param {boolean} removeBlob */
  function release(id, removeBlob) {
    const item = pending.get(id);
    if (!item) return;
    pending.delete(id);
    removeDraft(item.state, id, removeBlob);
  }

  /** @param {string[]} ids */
  function discard(ids) {
    if (!Array.isArray(ids)) throw new CatalogError('Укажите выбранные вложения.');
    for (const id of ids) release(requireId(id), true);
  }

  /** @param {Pick<RegistryRow, 'values'>} record */
  function saved(record) {
    for (const value of Object.values(record.values)) {
      if (Array.isArray(value)) for (const file of value) release(file.id, false);
    }
  }

  return {
    resolve, discard, saved,
    add(files) { for (const file of files) pending.set(file.id, file); },
    get: id => pending.get(id),
    all: () => [...pending.values()],
    unchanged: files => files.length === pending.size && files.every(file => pending.get(file.id) === file),
    clear: () => discard([...pending.keys()]),
  };
}
