import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CatalogError } from '../../shared/catalogError.js';

/** @import { ExcelImportReport, TableSchema, Values } from '../../shared/catalogTypes' */
/** @import { InventoryApi } from '../../shared/inventoryApi' */
/** @import { ImportBook } from '../import/readImportBook.js' */
/** @typedef {{ window: import('electron').BrowserWindow, database: number, active: boolean, release(): void }} ImportContext */
/** @typedef {{ revision: string, rows: Values[] }} CheckedRows */
/** @typedef {{ context: ImportContext, token: string, table: TableSchema, book: ImportBook, checked: CheckedRows | null }} Session */

/** @param {import('../ipc/types').DialogContext} context */
export function createExcelImport({ dialog, getWindow, services }) {
  /** @type {Session | undefined} */
  let session;
  let opening = false;

  function contextForWindow() {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    const context = { window, database: services.databaseRevision, active: true, release };
    const contents = context.window.webContents;
    function release() {
      context.active = false;
      if (session?.context === context) session = undefined;
      context.window.removeListener('closed', release);
      contents.removeListener('destroyed', release);
      contents.removeListener('render-process-gone', release);
      contents.removeListener('did-start-navigation', navigate);
    }
    /**
     * @param {{ isMainFrame?: boolean, isSameDocument?: boolean, isInPlace?: boolean }} event
     * @param {string} [_url]
     * @param {boolean} [isInPlace]
     * @param {boolean} [isMainFrame]
     */
    function navigate(event, _url, isInPlace, isMainFrame) {
      // Electron 22 passes positional arguments; current Electron supplies event details.
      if ((event.isMainFrame ?? isMainFrame) && !(event.isSameDocument ?? event.isInPlace ?? isInPlace)) release();
    }
    context.window.once('closed', release);
    contents.once('destroyed', release);
    contents.once('render-process-gone', release);
    contents.on('did-start-navigation', navigate);
    return context;
  }

  /** @param {ImportContext} context */
  function current(context) {
    return context.active && context.window === getWindow() && !context.window.isDestroyed()
      && context.database === services.databaseRevision;
  }

  /** @param {string} token */
  function requireSession(token) {
    if (session && !current(session.context)) session.context.release();
    if (!session || session.token !== token) {
      throw new CatalogError('Откройте книгу заново для текущего раздела.');
    }
    return session;
  }

  /** @type {InventoryApi['openExcelImport']} */
  async function open(input) {
    if (opening) throw new CatalogError('Дождитесь завершения выбора книги Excel.');
    /** @type {TableSchema} */
    const table = services.catalog.getTable(input?.tableId);
    const context = contextForWindow();
    if (!context) return null;
    opening = true;
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(context.window, {
        title: 'Заполнить раздел из Excel', buttonLabel: 'Выбрать книгу',
        filters: [{ name: 'Книга Excel', extensions: ['xlsx'] }], properties: ['openFile'],
      });
      const filePath = filePaths?.[0];
      if (canceled || !filePath) return null;
      if (!current(context)) throw new CatalogError('Окно или база изменились. Откройте книгу заново.');
      if (extname(filePath).toLowerCase() !== '.xlsx') throw new CatalogError('Выберите книгу Excel в формате .xlsx.');
      const { readImportBook } = await import('../import/readImportBook.js');
      const book = await readImportBook(filePath);
      if (!current(context)) throw new CatalogError('Окно или база изменились. Откройте книгу заново.');
      const token = randomUUID();
      session?.context.release();
      session = { context, token, table, book, checked: null };
      return {
        token, fileName: basename(filePath), sheetNames: book.sheetNames,
        fields: table.fields.map(({ key, label }) => ({ key, label })),
      };
    } finally {
      if (session?.context !== context) context.release();
      opening = false;
    }
  }

  /** @param {Parameters<InventoryApi['checkExcelImport']>[0]} input @returns {ExcelImportReport} */
  function check(input) {
    const active = requireSession(input?.token);
    active.checked = null;
    if (typeof input.hasHeader !== 'boolean' || !active.book.sheetNames.includes(input.sheetName)) {
      throw new CatalogError('Выберите лист и укажите, есть ли заголовки в первой строке.');
    }
    const { id, fields } = active.table;
    if (!isDeepStrictEqual(fields, services.catalog.getTable(id).fields)) {
      throw new CatalogError('Поля раздела изменились. Откройте заполнение из Excel заново.');
    }
    const { rows, ...report } = active.book.inspect(input.sheetName, input.hasHeader, fields);
    const revision = randomUUID();
    if (report.issueCount === 0 && report.rowCount > 0) active.checked = { revision, rows };
    return { revision, ...report };
  }

  /**
   * @param {Parameters<InventoryApi['applyExcelImport']>[0]} input
   * @returns {Awaited<ReturnType<InventoryApi['applyExcelImport']>>}
   */
  function apply(input) {
    const active = requireSession(input?.token);
    if (!active.checked || active.checked.revision !== input.revision) {
      throw new CatalogError('Проверьте выбранный лист перед добавлением записей.');
    }
    const { id: tableId, fields } = active.table;
    const result = services.catalog.importRecords({ tableId, fields, rows: active.checked.rows });
    active.context.release();
    return result;
  }

  /** @param {Parameters<InventoryApi['closeExcelImport']>[0]} input */
  function close(input) {
    if (session && session.token === input?.token) session.context.release();
  }

  return { open, check, apply, close, reset: () => session?.context.release() };
}
