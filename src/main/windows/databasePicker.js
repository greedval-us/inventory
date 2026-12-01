import { dirname, join } from 'node:path';

export function createDatabasePicker({ dialog, getWindow, services }) {
  let picking = false;

  async function pick(options, usePath, { save = false } = {}) {
    if (picking) return null;
    picking = true;
    try {
      const window = getWindow();
      const currentPath = services.info.databasePath;
      const directory = currentPath ? dirname(currentPath) : '';
      const defaultPath = save ? join(directory, 'new-inventory.sqlite') : directory;
      const result = await dialog[save ? 'showSaveDialog' : 'showOpenDialog'](window, {
        ...options,
        ...(defaultPath ? { defaultPath } : {}),
      });
      const filePath = save ? result.filePath : result.filePaths?.[0];
      if (result.canceled || !filePath || window.isDestroyed() || window !== getWindow()) return null;
      return await usePath(filePath);
    } finally {
      picking = false;
    }
  }

  return {
    relocate: () => pick({
      title: 'Выберите папку для базы Inventory',
      buttonLabel: 'Использовать папку',
      properties: ['openDirectory', 'createDirectory'],
    }, folder => services.relocateDatabase(folder)),
    open: () => pick({
      title: 'Открыть базу Inventory',
      properties: ['openFile'],
      filters: [{ name: 'Базы SQLite', extensions: ['sqlite', 'sqlite3', 'db'] }, { name: 'Все файлы', extensions: ['*'] }],
    }, file => services.openDatabase(file)),
    create: () => pick({
      title: 'Создать базу Inventory',
      buttonLabel: 'Создать базу',
      filters: [{ name: 'Базы SQLite', extensions: ['sqlite'] }],
    }, file => services.createDatabase(file), { save: true }),
  };
}
