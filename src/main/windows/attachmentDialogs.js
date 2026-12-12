import { win32 } from 'node:path';
import { attachmentKind } from '../../shared/attachmentKinds.js';
import { CatalogError } from '../../shared/catalogError.js';
import { isValidWindowsName } from '../attachments/fileNames.js';

/** @param {import('../ipc/types').DialogContext} context */
export function createAttachmentDialogs({ dialog, getWindow, services }) {
  // A dialog result belongs to the window and database which requested it.
  /**
   * @template {Electron.OpenDialogReturnValue | Electron.SaveDialogReturnValue} Result
   * @template Value, Cancelled
   * @param {(window: Electron.BrowserWindow) => Promise<Result>} show
   * @param {(result: Result) => Promise<Value>} apply
   * @param {Cancelled} canceledValue
   */
  async function choose(show, apply, canceledValue) {
    const window = getWindow();
    if (!window || window.isDestroyed()) return canceledValue;
    const path = services.info.databasePath;
    const revision = services.databaseRevision;
    const result = await show(window);
    if (result.canceled || !('filePaths' in result ? result.filePaths[0] : result.filePath)
      || window.isDestroyed() || window !== getWindow() || services.info.databasePath !== path
      || revision !== services.databaseRevision) {
      return canceledValue;
    }
    return apply(result);
  }

  return {
    /** @param {import('../../shared/inventoryApi').FileOwner} input */
    pick(input) {
      const { tableId, fieldKey, recordId = null } = input ?? {};
      const field = services.catalog.getFileField({ tableId, fieldKey, recordId });
      const kind = attachmentKind(field.fileKind);
      if (!kind) throw new CatalogError('Неизвестный тип вложения.');
      return choose(window => dialog.showOpenDialog(window, {
        title: 'Прикрепить файлы', buttonLabel: 'Прикрепить',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: kind.label, extensions: [...kind.extensions] }],
      }), ({ filePaths }) => services.attachments.stage({ tableId, fieldKey, recordId }, filePaths), []);
    },
    /** @param {import('../../shared/inventoryApi').FileRequest} input */
    saveAs(input) {
      const file = services.attachments.describe(input?.id);
      // An imported database can contain filenames created on a different operating system.
      const name = win32.basename(file.name).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '');
      const defaultPath = isValidWindowsName(name) ? name : 'Вложение';
      return choose(window => dialog.showSaveDialog(window, {
        title: 'Сохранить вложение как', defaultPath,
        properties: ['showOverwriteConfirmation', 'createDirectory'],
      }), async ({ filePath }) => {
        await services.attachments.download(file.id, filePath);
        return filePath;
      }, null);
    },
    chooseFolder() {
      return choose(window => dialog.showOpenDialog(window, {
        title: 'Папка для вложений', buttonLabel: 'Выбрать папку',
        properties: ['openDirectory', 'createDirectory'],
      }), async ({ filePaths }) => filePaths[0] ? services.attachments.setFolder(filePaths[0]) : null, null);
    },
  };
}
