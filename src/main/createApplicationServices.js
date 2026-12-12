import { DatabaseLocation } from './database/DatabaseLocation.js';
import { AttachmentStorage } from './attachments/AttachmentStorage.js';
import { createAttachmentDrafts } from './attachments/attachmentDrafts.js';
import { createCatalog } from './catalog/createCatalog.js';
import { createCopyOperations } from './catalog/copyOperations.js';
import { prepareDatabase, stageRelocation } from './attachments/storageLocation.js';
import { SettingsRepository } from './repositories/SettingsRepository.js';
import { SettingsService } from './services/SettingsService.js';

/** @param {{ userData: string, name: string, version: string }} options */
export function createApplicationServices({ userData, name, version }) {
  const database = new DatabaseLocation(userData);
  const drafts = createAttachmentDrafts(database);
  const catalog = createCatalog(database, { resolveStaged: drafts.resolve });
  const attachments = new AttachmentStorage(database, userData, catalog, drafts);
  let databaseRevision = 0;
  /** @returns {import('../shared/inventoryApi').AppInfo} */
  const info = () => ({ name, version, databasePath: database.filePath });
  /** @param {() => Promise<void>} operation */
  function selectDatabase(operation) {
    return attachments.duringMove(async () => {
      const previous = database.filePath;
      await operation();
      if (previous !== database.filePath) {
        databaseRevision++;
        attachments.reset();
      }
      return info();
    });
  }
  /**
   * @template Input, Result
   * @param {(input: Input) => Result} operation
   */
  function withCleanup(operation) {
    return (/** @type {Input} */ input) => {
      const result = operation(input);
      attachments.sweep();
      return result;
    };
  }
  return {
    get info() { return info(); },
    get databaseRevision() { return databaseRevision; },
    relocateDatabase: (/** @type {string} */ folder) => selectDatabase(() =>
      database.relocate(folder, target => stageRelocation(database, target))),
    openDatabase: (/** @type {string} */ file) => selectDatabase(() => database.openFile(file, prepareDatabase)),
    createDatabase: (/** @type {string} */ file) => selectDatabase(() => database.createFile(file)),
    settings: new SettingsService(new SettingsRepository(database)),
    attachments,
    catalog: {
      ...catalog,
      ...createCopyOperations(database, catalog, attachments),
      saveRecord: withCleanup((/** @type {import('./catalog/types').CatalogInput<'saveRecord'>} */ input) => {
        const record = catalog.saveRecord(input);
        drafts.saved(record);
        return record;
      }),
      deleteRecord: withCleanup(catalog.deleteRecord),
      updateTable: withCleanup(catalog.updateTable),
      deleteTable: withCleanup(catalog.deleteTable),
    },
    close() { attachments.close(); database.close(); },
  };
}
