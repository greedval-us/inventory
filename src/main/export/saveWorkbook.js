import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CatalogError } from '../../shared/catalogError.js';
import { errorCode } from '../systemError.js';

/**
 * @param {import('../catalog/exportSheets.js').ExportSheet[]} sheets
 * @param {string} filePath
 * @param {() => boolean} [isCurrent]
 * @returns {Promise<number | null>}
 */
export async function saveWorkbook(sheets, filePath, isCurrent = () => true) {
  const cancelled = new Error('Экспорт отменён.');
  function assertCurrent() {
    if (!isCurrent()) throw cancelled;
  }
  // Load the Excel writer only when the first export is requested.
  const { writeWorkbook } = await import('./workbook.js');
  const temporary = join(dirname(filePath), '.inventory-' + randomUUID() + '.tmp');
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.close();
      const rowCount = await writeWorkbook(sheets, temporary, assertCurrent);
      // Replace the destination only after the complete XLSX has been written.
      assertCurrent();
      await rename(temporary, filePath);
      return rowCount;
    } finally {
      await rm(temporary, { force: true });
    }
  } catch (error) {
    if (error === cancelled) return null;
    const code = errorCode(error);
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      throw new CatalogError('Не удалось сохранить книгу. Закройте файл в Excel или выберите другую папку.');
    }
    if (code === 'ENOSPC') throw new CatalogError('На диске недостаточно места для книги Excel.');
    if (code === 'ENOENT') throw new CatalogError('Папка для сохранения недоступна. Выберите другую.');
    throw error;
  }
}
