import { CATALOG_CHANNELS, CHANNELS } from './channels.js';
import { validateAppearance, validateTheme } from './settings.js';

/** @param {import('./inventoryApi').Invoke} invoke */
export function createBridge(invoke) {
  /** @satisfies {import('./inventoryApi').InventoryApi} */
  const api = {
    getInfo: () => invoke(CHANNELS.GET_INFO),
    relocateDatabase: () => invoke(CHANNELS.RELOCATE_DATABASE),
    openDatabase: () => invoke(CHANNELS.OPEN_DATABASE),
    createDatabase: () => invoke(CHANNELS.CREATE_DATABASE),
    exportExcel: selection => invoke(CHANNELS.EXPORT_EXCEL, selection),
    openExcelImport: input => invoke(CHANNELS.OPEN_EXCEL_IMPORT, input),
    checkExcelImport: input => invoke(CHANNELS.CHECK_EXCEL_IMPORT, input),
    applyExcelImport: input => invoke(CHANNELS.APPLY_EXCEL_IMPORT, input),
    closeExcelImport: input => invoke(CHANNELS.CLOSE_EXCEL_IMPORT, input),
    pickAttachments: input => invoke(CHANNELS.PICK_ATTACHMENTS, input),
    discardAttachments: input => invoke(CHANNELS.DISCARD_ATTACHMENTS, input),
    saveAttachmentAs: input => invoke(CHANNELS.SAVE_ATTACHMENT_AS, input),
    previewAttachment: input => invoke(CHANNELS.PREVIEW_ATTACHMENT, input),
    getAttachmentFolder: () => invoke(CHANNELS.GET_ATTACHMENT_FOLDER),
    chooseAttachmentFolder: () => invoke(CHANNELS.CHOOSE_ATTACHMENT_FOLDER),
    resetAttachmentFolder: () => invoke(CHANNELS.RESET_ATTACHMENT_FOLDER),
    getTheme: () => invoke(CHANNELS.GET_THEME),
    setTheme: async theme => invoke(CHANNELS.SET_THEME, validateTheme(theme)),
    getAppearance: () => invoke(CHANNELS.GET_APPEARANCE),
    setAppearance: async appearance => invoke(CHANNELS.SET_APPEARANCE, validateAppearance(appearance)),
    listTables: () => invoke(CATALOG_CHANNELS.listTables),
    listTableSorts: () => invoke(CATALOG_CHANNELS.listTableSorts),
    setTableSort: input => invoke(CATALOG_CHANNELS.setTableSort, input),
    listColumnWidths: () => invoke(CATALOG_CHANNELS.listColumnWidths),
    setColumnWidth: input => invoke(CATALOG_CHANNELS.setColumnWidth, input),
    createTable: input => invoke(CATALOG_CHANNELS.createTable, input),
    copyTableStructure: input => invoke(CATALOG_CHANNELS.copyTableStructure, input),
    updateTable: input => invoke(CATALOG_CHANNELS.updateTable, input),
    previewFieldOptions: input => invoke(CATALOG_CHANNELS.previewFieldOptions, input),
    moveTable: input => invoke(CATALOG_CHANNELS.moveTable, input),
    deleteTable: input => invoke(CATALOG_CHANNELS.deleteTable, input),
    listCollections: () => invoke(CATALOG_CHANNELS.listCollections),
    moveCollection: input => invoke(CATALOG_CHANNELS.moveCollection, input),
    saveCollection: input => invoke(CATALOG_CHANNELS.saveCollection, input),
    deleteCollection: input => invoke(CATALOG_CHANNELS.deleteCollection, input),
    searchRecords: (input = {}) => invoke(CATALOG_CHANNELS.searchRecords, input),
    searchRecordGroups: (input = {}) => invoke(CATALOG_CHANNELS.searchRecordGroups, input),
    saveRecord: input => invoke(CATALOG_CHANNELS.saveRecord, input),
    copyRecord: input => invoke(CATALOG_CHANNELS.copyRecord, input),
    deleteRecord: input => invoke(CATALOG_CHANNELS.deleteRecord, input),
  };
  return Object.freeze(api);
}
