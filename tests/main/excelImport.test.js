import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import ExcelJS from 'exceljs';
import { createApplicationServices } from '../../src/main/createApplicationServices.js';
import { createExcelImport } from '../../src/main/windows/excelImport.js';
import { registerIpcHandlers } from '../../src/main/ipc/registerIpcHandlers.js';
import { CHANNELS } from '../../src/shared/channels.js';

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), 'inventory-excel-import-'));
  const services = createApplicationServices({ userData: folder, name: 'Inventory', version: 'test' });
  t.after(async () => { services.close(); await rm(folder, { recursive: true, force: true }); });
  const table = services.catalog.createTable({ name: 'Диски', fields: [{ label: 'Номер', type: 'number', required: true }] });
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('Верно').addRows([['Число'], [245], [260]]);
  workbook.addWorksheet('Ошибка').addRows([['Число'], [15], ['не число']]);
  const file = join(folder, 'Книга.xlsx');
  await workbook.xlsx.writeFile(file);
  const window = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: new EventEmitter() });
  const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [file] }) };
  const importer = createExcelImport({ services, getWindow: () => window, dialog });
  return { importer, services, tableId: table.id, folder, dialog, window };
}

test('импорт применяет только последний успешный отчёт по выбранной книге и только один раз', async t => {
  const { importer, services, tableId, dialog } = await fixture(t);
  const { token, fileName, fields } = await importer.open({ tableId });
  assert.equal(fileName, 'Книга.xlsx');
  assert.deepEqual(fields, [{ key: 'f_1', label: 'Номер' }]);
  const check = sheetName => importer.check({ token, sheetName, hasHeader: true });
  const apply = revision => importer.apply({ token, revision });
  const previous = check('Верно');
  const invalid = check('Ошибка');
  assert.equal(invalid.issues[0].cell, 'A3');
  assert.throws(() => apply(previous.revision), /Проверьте/);
  assert.throws(() => apply(invalid.revision), /Проверьте/);
  assert.equal(services.catalog.searchRecords({ tableId }).total, 0);
  const { revision } = check('Верно');
  dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  assert.equal(await importer.open({ tableId }), null);
  assert.deepEqual(apply(revision), { added: 2 });
  assert.throws(() => apply(revision), /заново/);
  assert.equal(services.catalog.searchRecords({ tableId }).total, 2);
});

test('повторный выбор, закрытие, смена структуры и смена базы исключают применение устаревшей проверки', async t => {
  const { importer, services, tableId, folder } = await fixture(t);
  const first = await importer.open({ tableId });
  const second = await importer.open({ tableId });
  const verify = ({ token }) => importer.check({ token, sheetName: 'Верно', hasHeader: true });
  assert.throws(() => verify(first), /заново/);
  importer.close(first);
  const report = verify(second);
  services.catalog.updateTable({ id: tableId, fields: [{ key: 'f_1', label: 'Ёмкость', type: 'number' }] });
  assert.throws(() => importer.apply({ token: second.token, revision: report.revision }), /измен|заново/i);
  assert.throws(() => verify(second), /измен/i);
  importer.close(second);
  assert.throws(() => verify(second), /заново/);
  const next = await importer.open({ tableId });
  const { revision } = verify(next);
  const original = services.info.databasePath;
  const destination = join(folder, 'другая база');
  await mkdir(destination);
  await services.relocateDatabase(destination);
  await services.openDatabase(original);
  assert.throws(() => importer.apply({ token: next.token, revision }), /заново/);
  assert.equal(services.catalog.searchRecords({ tableId }).total, 0);
});

test('потеря документа освобождает сессию импорта без запроса от renderer', async t => {
  const { importer, tableId, window } = await fixture(t);
  const invalidate = [
    () => window.webContents.emit('render-process-gone', {}, { reason: 'crashed' }),
    () => window.webContents.emit('destroyed'),
    () => window.emit('closed'),
    () => window.webContents.emit('did-start-navigation', { isSameDocument: false, isMainFrame: true }),
    () => window.webContents.emit('did-start-navigation', {}, 'file:///index.html', false, true),
  ];
  for (const loseDocument of invalidate) {
    const { token } = await importer.open({ tableId });
    const report = importer.check({ token, sheetName: 'Верно', hasHeader: true });
    loseDocument();
    assert.throws(() => importer.apply({ token, revision: report.revision }), /заново/);
    assert.deepEqual(window.eventNames(), []);
    assert.deepEqual(window.webContents.eventNames(), []);
  }
});

test('навигация внутри страницы сохраняет импорт, обработчики не накапливаются при повторном выборе', async t => {
  const { importer, tableId, window } = await fixture(t);
  for (let i = 0; i < 12; i++) {
    const { token } = await importer.open({ tableId });
    window.webContents.emit('did-start-navigation', { isSameDocument: true, isMainFrame: true });
    window.webContents.emit('did-start-navigation', {}, 'file:///index.html#/settings', true, true);
    window.webContents.emit('did-start-navigation', { isSameDocument: false, isMainFrame: false });
    assert.equal(importer.check({ token, sheetName: 'Верно', hasHeader: true }).rowCount, 2);
    assert.equal(window.listenerCount('closed'), 1);
    for (const event of ['render-process-gone', 'destroyed', 'did-start-navigation']) {
      assert.equal(window.webContents.listenerCount(event), 1);
    }
    if (i === 11) importer.close({ token });
  }
  assert.deepEqual(window.eventNames(), []);
  assert.deepEqual(window.webContents.eventNames(), []);
});

test('перезагрузка во время выбора книги не оставляет сессию для исчезнувшего документа', async t => {
  const { importer, tableId, window, dialog, folder } = await fixture(t);
  let respond;
  dialog.showOpenDialog = () => new Promise(resolve => { respond = resolve; });
  const opening = importer.open({ tableId });
  window.webContents.emit('did-start-navigation', { isSameDocument: false, isMainFrame: true });
  respond({ canceled: false, filePaths: [join(folder, 'Книга.xlsx')] });
  await assert.rejects(opening, /заново/);
  assert.deepEqual(window.eventNames(), []);
  assert.deepEqual(window.webContents.eventNames(), []);
});

test('смена базы через IPC освобождает книгу, отмена выбора сохраняет текущую проверку', async t => {
  const { services, tableId, window, dialog, folder } = await fixture(t);
  const rendererUrl = 'file:///inventory/index.html';
  const frame = { url: rendererUrl };
  window.webContents.mainFrame = frame;
  const handlers = new Map();
  registerIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    getWindow: () => window, dialog, services, rendererUrl,
  });
  const invoke = (channel, input) => handlers.get(channel)({ sender: window.webContents, senderFrame: frame }, input);
  const { token } = await invoke(CHANNELS.OPEN_EXCEL_IMPORT, { tableId });
  dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  assert.equal(await invoke(CHANNELS.OPEN_DATABASE), null);
  assert.equal((await invoke(CHANNELS.CHECK_EXCEL_IMPORT, { token, sheetName: 'Верно', hasHeader: true })).rowCount, 2);
  const destination = join(folder, 'Перенос');
  await mkdir(destination);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [destination] });
  await invoke(CHANNELS.RELOCATE_DATABASE);
  assert.deepEqual(window.eventNames(), []);
  assert.deepEqual(window.webContents.eventNames(), []);
  await assert.rejects(invoke(CHANNELS.CHECK_EXCEL_IMPORT, { token, sheetName: 'Верно', hasHeader: true }), /заново/);
});
