import { tableAttachments } from './attachments.js';
import { positiveId } from './schema.js';
import { prepareTableCopy } from './tables.js';
/** @import { CatalogInput } from './types' */

/**
 * @param {import('../database/types').DatabaseHandle} database
 * @param {ReturnType<typeof import('./createCatalog.js').createCatalog>} catalog
 * @param {import('../attachments/AttachmentStorage.js').AttachmentStorage} attachments
 */
export function createCopyOperations(database, catalog, attachments) {
  return {
    /** @param {CatalogInput<'copyTableStructure'>} input */
    copyTableStructure(input) {
      if (input?.includeRecords !== true) return catalog.copyTableStructure(input);
      return copyTable(input);
    },
    /** @param {CatalogInput<'copyRecord'>} input */
    async copyRecord(input) {
      const files = tableAttachments(database.open(), positiveId(input?.tableId), positiveId(input?.id));
      return attachments.copyFiles(files, copies => catalog.copyRecord(input, copies), 'Не удалось скопировать запись.');
    },
  };

  /** @param {CatalogInput<'copyTableStructure'>} input */
  async function copyTable(input) {
    const db = database.open();
    const { source } = prepareTableCopy(db, input);
    const files = tableAttachments(db, source.id);
    return attachments.copyFiles(files, copies => catalog.copyTableStructure(input, copies), 'Не удалось скопировать раздел.');
  }
}
