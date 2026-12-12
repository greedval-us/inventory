import { dirname, join } from 'node:path';

/** @param {import('../ipc/types').DialogContext} context */
export function createDatabasePicker({ dialog, getWindow, services }) {
  let picking = false;

  /**
   * @param {{ save: true, options: Electron.SaveDialogOptions } | { save: false, options: Electron.OpenDialogOptions }} picker
   * @param {(path: string) => Promise<import('../../shared/inventoryApi').AppInfo>} usePath
   */
  async function pick({ save, options }, usePath) {
    if (picking) return null;
    picking = true;
    try {
      const window = getWindow();
      if (!window || window.isDestroyed()) return null;
      const currentPath = services.info.databasePath;
      const directory = currentPath ? dirname(currentPath) : '';
      const defaultPath = save ? join(directory, 'new-inventory.sqlite') : directory;
      const location = defaultPath ? { defaultPath } : {};
      const result = save
        ? await dialog.showSaveDialog(window, { ...options, ...location })
        : await dialog.showOpenDialog(window, { ...options, ...location });
      const filePath = 'filePath' in result ? result.filePath : result.filePaths?.[0];
      if (result.canceled || !filePath || window.isDestroyed() || window !== getWindow()) return null;
      return await usePath(filePath);
    } finally {
      picking = false;
    }
  }

  return {
    relocate: () => pick({ save: false, options: {
      title: 'Выберите папку для базы Inventory',
      buttonLabel: 'Использовать папку',
      properties: ['openDirectory', 'createDirectory'],
    } }, services.relocateDatabase),
    open: () => pick({ save: false, options: {
      title: 'Открыть базу Inventory',
      properties: ['openFile'],
      filters: [{ name: 'Базы SQLite', extensions: ['sqlite', 'sqlite3', 'db'] }, { name: 'Все файлы', extensions: ['*'] }],
    } }, services.openDatabase),
    create: () => pick({ save: true, options: {
      title: 'Создать базу Inventory',
      buttonLabel: 'Создать базу',
      filters: [{ name: 'Базы SQLite', extensions: ['sqlite'] }],
    } }, services.createDatabase),
  };
}
