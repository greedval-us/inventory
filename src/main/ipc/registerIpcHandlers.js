import { CATALOG_CHANNELS, CHANNELS } from '../../shared/channels.js';
import { CatalogError } from '../../shared/catalogError.js';
import { isRendererPage } from '../windows/rendererUrl.js';
import { createDatabasePicker } from '../windows/databasePicker.js';
import { createExcelExport } from '../windows/excelExport.js';
import { createExcelImport } from '../windows/excelImport.js';
import { createAttachmentDialogs } from '../windows/attachmentDialogs.js';

/** @param {import('./types').IpcContext} context */
export function registerIpcHandlers({ ipcMain, dialog, getWindow, rendererUrl, services, photos }) {
  const picker = createDatabasePicker({ dialog, getWindow, services });
  const attachments = createAttachmentDialogs({ dialog, getWindow, services });
  const excelImport = createExcelImport({ dialog, getWindow, services });
  /** @param {import('../../shared/inventoryApi').InventoryApi['openDatabase']} action */
  async function chooseDatabase(action) {
    const revision = services.databaseRevision;
    try { return await action(); }
    finally { if (services.databaseRevision !== revision) excelImport.reset(); }
  }
  /**
   * @template {keyof import('../../shared/inventoryApi').ChannelApi} C
   * @param {C} channel
   * @param {NoInfer<import('./types').ChannelHandler<C>>} action
   */
  function handle(channel, action) {
    ipcMain.handle(channel, async (event, ...args) => {
      const window = getWindow();
      const frame = event.senderFrame;
      if (!window || window.isDestroyed() || event.sender !== window.webContents
        || !frame || frame !== window.webContents.mainFrame || !isRendererPage(frame.url, rendererUrl)) {
        throw new Error('Запрос отклонён.');
      }
      try {
        // Electron erases the argument tuple. Services validate the actual input at runtime.
        return await action(.../** @type {Parameters<typeof action>} */ (args));
      } catch (error) {
        if (error instanceof CatalogError) throw new Error(error.message);
        console.error(`Inventory IPC ${channel}`, error);
        throw new Error('Не удалось выполнить операцию с локальными данными.');
      }
    });
  }

  handle(CHANNELS.GET_INFO, () => services.info);
  handle(CHANNELS.RELOCATE_DATABASE, () => chooseDatabase(picker.relocate));
  handle(CHANNELS.OPEN_DATABASE, () => chooseDatabase(picker.open));
  handle(CHANNELS.CREATE_DATABASE, () => chooseDatabase(picker.create));
  handle(CHANNELS.EXPORT_EXCEL, createExcelExport({ dialog, getWindow, services }));
  handle(CHANNELS.OPEN_EXCEL_IMPORT, excelImport.open);
  handle(CHANNELS.CHECK_EXCEL_IMPORT, excelImport.check);
  handle(CHANNELS.APPLY_EXCEL_IMPORT, excelImport.apply);
  handle(CHANNELS.CLOSE_EXCEL_IMPORT, excelImport.close);
  handle(CHANNELS.PICK_ATTACHMENTS, attachments.pick);
  handle(CHANNELS.SAVE_ATTACHMENT_AS, attachments.saveAs);
  handle(CHANNELS.PREVIEW_ATTACHMENT, input => photos.preview(input));
  handle(CHANNELS.DISCARD_ATTACHMENTS, input => services.attachments.discard(input?.ids));
  handle(CHANNELS.GET_ATTACHMENT_FOLDER, () => services.attachments.location());
  handle(CHANNELS.CHOOSE_ATTACHMENT_FOLDER, attachments.chooseFolder);
  handle(CHANNELS.RESET_ATTACHMENT_FOLDER, () => services.attachments.setFolder(null));
  handle(CHANNELS.GET_THEME, () => services.settings.getTheme());
  handle(CHANNELS.SET_THEME, theme => services.settings.setTheme(theme));
  handle(CHANNELS.GET_APPEARANCE, () => services.settings.getAppearance());
  handle(CHANNELS.SET_APPEARANCE, appearance => services.settings.setAppearance(appearance));
  /** @type {import('./types').CatalogHandlers} */
  const catalog = services.catalog;
  /** @template {keyof import('./types').CatalogHandlers} K @param {K} name */
  function registerCatalog(name) {
    handle(CATALOG_CHANNELS[name], (...args) => catalog[name](...args));
  }
  const operations = /** @type {(keyof typeof CATALOG_CHANNELS)[]} */ (Object.keys(CATALOG_CHANNELS));
  for (const operation of operations) {
    registerCatalog(operation);
  }
}
