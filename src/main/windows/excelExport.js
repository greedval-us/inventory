import { extname } from 'node:path';
import { CatalogError } from '../../shared/catalogError.js';
import { sameFile } from '../database/databaseFiles.js';
import { saveWorkbook } from '../export/saveWorkbook.js';

const noRecords = 'По выбранному фильтру нет записей. Измените условия поиска.';

/**
 * @param {import('../ipc/types').DialogContext} context
 * @returns {import('../../shared/inventoryApi').InventoryApi['exportExcel']}
 */
export function createExcelExport({ dialog, getWindow, services }) {
  let exporting = false;
  return async input => {
    if (exporting) throw new CatalogError('Дождитесь завершения текущего экспорта.');
    exporting = true;
    try {
      const revision = services.databaseRevision;
      const names = services.catalog.exportSheetNames(input);
      if (!names.length) throw new CatalogError(noRecords);
      const label = names.length === 1 ? names[0]?.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, ' ') : '';
      const fileName = label ? 'Inventory — ' + Array.from(label).slice(0, 70).join('').trim() : 'Inventory';
      const parent = getWindow();
      if (!parent || parent.isDestroyed()) return null;
      const isCurrent = () => !parent.isDestroyed() && parent === getWindow() && revision === services.databaseRevision;
      const { canceled, filePath } = await dialog.showSaveDialog(parent, {
        title: 'Экспорт в Excel', buttonLabel: 'Сохранить', defaultPath: fileName + '.xlsx',
        filters: [{ name: 'Книга Excel', extensions: ['xlsx'] }],
        properties: ['showOverwriteConfirmation', 'createDirectory'],
      });
      if (canceled || !filePath || !isCurrent()) return null;
      if (extname(filePath).toLowerCase() !== '.xlsx') throw new CatalogError('Укажите имя файла с расширением .xlsx.');
      if (sameFile(filePath, services.info.databasePath)) throw new CatalogError('Выберите для выгрузки отдельный файл. Этот файл используется как база данных.');
      return await services.catalog.withExportSheets(input, async sheets => {
        if (!sheets.length) throw new CatalogError(noRecords);
        const rowCount = await saveWorkbook(sheets, filePath, isCurrent);
        return rowCount === null ? null : { filePath, sheetCount: sheets.length, rowCount };
      });
    } finally {
      exporting = false;
    }
  };
}
