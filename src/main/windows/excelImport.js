import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CatalogError } from '../../shared/catalogError.js';

export function createExcelImport({ dialog, getWindow, services }) {
  let session;
  let opening = false;

  function contextForWindow() {
    const context = { window: getWindow(), database: services.databaseRevision, active: true };
    const contents = context.window.webContents;
    function release() {
      context.active = false;
      context.book = undefined;
      context.checked = null;
      if (session === context) session = undefined;
      context.window.removeListener('closed', release);
      contents.removeListener('destroyed', release);
      contents.removeListener('render-process-gone', release);
      contents.removeListener('did-start-navigation', navigate);
    }
    function navigate(event, _url, isInPlace, isMainFrame) {
      // Electron 22 passes positional arguments; current Electron supplies event details.
      if ((event.isMainFrame ?? isMainFrame) && !(event.isSameDocument ?? event.isInPlace ?? isInPlace)) release();
    }
    context.release = release;
    context.window.once('closed', release);
    contents.once('destroyed', release);
    contents.once('render-process-gone', release);
    contents.on('did-start-navigation', navigate);
    return context;
  }

  function current(context) {
    return context.active && context.window === getWindow() && !context.window.isDestroyed()
      && context.database === services.databaseRevision;
  }

  function requireSession(token) {
    if (session && !current(session)) session.release();
    if (!session || session.token !== token) {
      throw new CatalogError('Откройте книгу заново для текущего раздела.');
    }
    return session;
  }

  async function open(input) {
    if (opening) throw new CatalogError('Дождитесь завершения выбора книги Excel.');
    const table = services.catalog.getTable(input?.tableId);
    const context = contextForWindow();
    opening = true;
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(context.window, {
        title: 'Заполнить раздел из Excel', buttonLabel: 'Выбрать книгу',
        filters: [{ name: 'Книга Excel', extensions: ['xlsx'] }], properties: ['openFile'],
      });
      if (canceled || !filePaths?.length) return null;
      if (!current(context)) throw new CatalogError('Окно или база изменились. Откройте книгу заново.');
      const [filePath] = filePaths;
      if (extname(filePath).toLowerCase() !== '.xlsx') throw new CatalogError('Выберите книгу Excel в формате .xlsx.');
      const { readImportBook } = await import('../import/readImportBook.js');
      const book = await readImportBook(filePath);
      if (!current(context)) throw new CatalogError('Окно или база изменились. Откройте книгу заново.');
      const token = randomUUID();
      session?.release();
      session = Object.assign(context, { token, table, book, checked: null });
      return {
        token, fileName: basename(filePath), sheetNames: book.sheetNames,
        fields: table.fields.map(({ key, label }) => ({ key, label })),
      };
    } finally {
      if (session !== context) context.release();
      opening = false;
    }
  }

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

  function apply(input) {
    const active = requireSession(input?.token);
    if (!active.checked || active.checked.revision !== input.revision) {
      throw new CatalogError('Проверьте выбранный лист перед добавлением записей.');
    }
    const { id: tableId, fields } = active.table;
    const result = services.catalog.importRecords({ tableId, fields, rows: active.checked.rows });
    active.release();
    return result;
  }

  function close(input) {
    if (session && session.token === input?.token) session.release();
  }

  return { open, check, apply, close, reset: () => session?.release() };
}
