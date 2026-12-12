import { deleteCollection, listCollections, moveCollection, saveCollection } from './collections.js';
import { copyTableStructure, deleteTable, getFileField, getTable, insertTable, listTables, moveTable, previewFieldOptions, updateTable } from './tables.js';
import { copyRecord, deleteRecord, importRecords, saveRecord } from './records.js';
import { searchRecordGroups, searchRecords } from './search.js';
import { exportSheetNames, exportSheets, withExportSheets } from './exportSheets.js';
import { listTableSorts, setTableSort } from './tableSorts.js';
import { listColumnWidths, setColumnWidth } from './columnWidths.js';
import { getAttachment, listAttachments } from './attachments.js';
import { CatalogError } from '../../shared/catalogError.js';
import { dbString } from '../database/values.js';
/** @import { DatabaseSync } from 'node:sqlite' */
/** @import { DatabaseHandle } from '../database/types' */
/** @import { CatalogInput, ResolveStaged } from './types' */
/** @import { FileRequest, RecordId } from '../../shared/inventoryApi' */

/** @param {DatabaseHandle} database @param {'BEGIN' | 'BEGIN IMMEDIATE'} begin */
function transaction(database, begin) {
  /**
   * @template {unknown[]} Args
   * @template Result
   * @param {(db: DatabaseSync, ...args: Args) => Result} operation
   * @returns {(...args: Args) => Result}
   */
  function wrap(operation) {
    return (...args) => {
      const db = database.open();
      db.exec(begin);
      try {
        const result = operation(db, ...args);
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    };
  }
  return wrap;
}

/** @param {DatabaseHandle} database @param {{resolveStaged?: ResolveStaged}} [options] */
export function createCatalog(database, { resolveStaged } = {}) {
  const read = transaction(database, 'BEGIN');
  const write = transaction(database, 'BEGIN IMMEDIATE');
  const forgetRemovedAttachments = write((db, /** @type {string[]} */ ids) => {
    const remove = db.prepare('DELETE FROM removed_attachments WHERE id = ?');
    for (const id of ids) remove.run(id);
  });
  return {
    listTables: () => listTables(database.open()),
    getTable: read(getTable),
    listTableSorts: () => listTableSorts(database.open()),
    setTableSort: write(setTableSort),
    listColumnWidths: () => listColumnWidths(database.open()),
    setColumnWidth: write(setColumnWidth),
    createTable: write(insertTable),
    copyTableStructure: write(copyTableStructure),
    updateTable: write(updateTable),
    previewFieldOptions: read(previewFieldOptions),
    moveTable: write(moveTable),
    deleteTable: write(deleteTable),
    listCollections: () => listCollections(database.open()),
    moveCollection: write(moveCollection),
    saveCollection: write(saveCollection),
    deleteCollection: (/** @type {CatalogInput<'deleteCollection'>} */ input) => deleteCollection(database.open(), input),
    saveRecord: write((db, /** @type {CatalogInput<'saveRecord'>} */ input) => saveRecord(db, input, resolveStaged)),
    copyRecord: write(copyRecord),
    importRecords: write(importRecords),
    deleteRecord: (/** @type {RecordId} */ input) => deleteRecord(database.open(), input),
    searchRecords: read(searchRecords),
    searchRecordGroups: read(searchRecordGroups),
    exportSheetNames: read(exportSheetNames),
    exportSheets: read(exportSheets),
    /**
     * @template T
     * @param {import('../../shared/inventoryApi').ExportSelection} input
     * @param {(sheets: import('./exportSheets.js').ExportSheet[]) => Promise<T>} consume
     */
    async withExportSheets(input, consume) {
      if (!database.filePath) throw new CatalogError('Откройте базу перед экспортом.');
      return withExportSheets(database.filePath, input, consume);
    },
    getFileField: read(getFileField),
    getAttachment: read(getAttachment),
    getImageAttachment: read((db, /** @type {FileRequest} */ owner) => {
      const field = getFileField(db, owner);
      if (field.fileKind !== 'image') throw new CatalogError('Просмотр доступен в поле «Фото и изображения».');
      return resolveStaged?.(owner.id, owner) ?? getAttachment(db, owner.id, owner);
    }),
    listAttachments: read(listAttachments),
    listRemovedAttachmentIds: read(db => db.prepare('SELECT id FROM removed_attachments').all().map(file => dbString(file.id))),
    listRemovedAttachments: read(db => db.prepare('SELECT id, storage FROM removed_attachments').all().map(file => ({
      id: dbString(file.id), storage: file.storage === null ? null : dbString(file.storage),
    }))),
    forgetRemovedAttachments,
    forgetRemovedAttachment: (/** @type {string} */ id) => forgetRemovedAttachments([id]),
  };
}
