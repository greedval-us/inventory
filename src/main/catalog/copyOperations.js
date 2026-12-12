import { tableAttachments } from './attachments.js';
import { positiveId } from './schema.js';
import { prepareTableCopy } from './tables.js';

export function createCopyOperations(database, catalog, attachments) {
  return {
    copyTableStructure(input) {
      if (input?.includeRecords !== true) return catalog.copyTableStructure(input);
      return copyTable(input);
    },
    async copyRecord(input) {
      const files = tableAttachments(database.open(), positiveId(input?.tableId), positiveId(input?.id));
      return attachments.copyFiles(files, copies => catalog.copyRecord(input, copies), 'Не удалось скопировать запись.');
    },
  };

  async function copyTable(input) {
    const db = database.open();
    const { source } = prepareTableCopy(db, input);
    const files = tableAttachments(db, source.id);
    return attachments.copyFiles(files, copies => catalog.copyTableStructure(input, copies), 'Не удалось скопировать раздел.');
  }
}
