import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { registerIpcHandlers } from '../../src/main/ipc/registerIpcHandlers.js';
import { CHANNELS } from '../../src/shared/channels.js';
import { DEV_SERVER_URL } from '../../src/shared/runtime.js';
import { CatalogError } from '../../src/shared/catalogError.js';

test('IPC принимает запросы только из главного документа открытого окна', async () => {
  const handlers = new Map();
  const rendererUrl = DEV_SERVER_URL + '/';
  const mainFrame = { url: rendererUrl + '#/settings' };
  const webContents = { mainFrame };
  const window = { webContents, isDestroyed: () => false };
  const info = { name: 'Inventory', version: '0.1.0', databasePath: '/data/inventory.sqlite' };
  registerIpcHandlers({
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    getWindow: () => window, rendererUrl, services: { info },
  });
  const invoke = (sender, senderFrame) => handlers.get(CHANNELS.GET_INFO)({ sender, senderFrame });
  assert.deepEqual(await invoke(webContents, mainFrame), info);
  await assert.rejects(invoke(webContents, { url: mainFrame.url }), /отклонён/);
  await assert.rejects(invoke({}, mainFrame), /отклонён/);
  mainFrame.url = rendererUrl + 'other.html';
  await assert.rejects(invoke(webContents, mainFrame), /отклонён/);
});

test('выбор файла базы использует результат диалога и передаёт сообщения об ошибках в интерфейс', async () => {
  const handlers = new Map();
  const frame = { url: 'file:///inventory/index.html#/settings' };
  const window = { webContents: { mainFrame: frame }, isDestroyed: () => false };
  let respond;
  const paths = [];
  const dialog = { showOpenDialog: () => new Promise(resolve => { respond = resolve; }) };
  registerIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    getWindow: () => window, rendererUrl: 'file:///inventory/index.html', dialog,
    services: {
      info: { databasePath: null },
      openDatabase(path) { paths.push(path); throw new CatalogError('Выберите базу Inventory.'); },
    },
  });
  const choose = () => handlers.get(CHANNELS.OPEN_DATABASE)({ sender: window.webContents, senderFrame: frame }, 'ignored');
  const canceled = choose();
  assert.equal(await choose(), null);
  respond({ canceled: true, filePaths: [] });
  assert.equal(await canceled, null);
  assert.deepEqual(paths, []);
  const invalid = choose();
  respond({ canceled: false, filePaths: ['selected.sqlite'] });
  await assert.rejects(invalid, /Выберите базу Inventory/);
  assert.deepEqual(paths, ['selected.sqlite']);
});

function databaseDialogs(databasePath = join('data', 'inventory.sqlite')) {
  const handlers = new Map();
  const frame = { url: 'file:///inventory/index.html#/settings' };
  const window = { webContents: { mainFrame: frame }, isDestroyed: () => false };
  let currentWindow = window;
  const dialogs = [];
  const actions = [];
  const services = { info: { databasePath } };
  for (const operation of ['createDatabase', 'openDatabase', 'relocateDatabase']) {
    services[operation] = path => {
      actions.push({ operation, path });
      return { databasePath: path };
    };
  }
  const show = kind => (owner, options) => new Promise(resolve => {
    dialogs.push({ kind, owner, options, resolve });
  });
  registerIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    getWindow: () => currentWindow, rendererUrl: 'file:///inventory/index.html',
    dialog: { showOpenDialog: show('open'), showSaveDialog: show('save') }, services,
  });
  return {
    window, dialogs, actions, services,
    replaceWindow: () => { currentWindow = { ...window }; },
    invoke(channel, ...args) {
      const handler = handlers.get(channel);
      assert.equal(typeof handler, 'function', 'IPC operation must be registered');
      return handler({ sender: window.webContents, senderFrame: frame }, ...args);
    },
  };
}

test('создание базы получает имя файла из диалога сохранения, игнорируя путь renderer', async () => {
  const context = databaseDialogs();
  const pending = context.invoke(CHANNELS.CREATE_DATABASE, 'untrusted.sqlite');
  const [dialog] = context.dialogs;
  assert.equal(dialog.kind, 'save');
  assert.equal(dialog.owner, context.window);
  assert.equal(dialog.options.defaultPath, join('data', 'new-inventory.sqlite'));
  assert.deepEqual(dialog.options.filters, [{ name: 'Базы SQLite', extensions: ['sqlite'] }]);
  dialog.resolve({ canceled: false, filePath: 'chosen.sqlite' });
  assert.deepEqual(await pending, { databasePath: 'chosen.sqlite' });
  assert.deepEqual(context.actions, [{ operation: 'createDatabase', path: 'chosen.sqlite' }]);
});

test('отмена создания и отсутствие имени файла не изменяют базу и разрешают новый выбор', async () => {
  const context = databaseDialogs(null);
  for (const result of [{ canceled: true, filePath: 'ignored.sqlite' }, { canceled: false }]) {
    const pending = context.invoke(CHANNELS.CREATE_DATABASE);
    const dialog = context.dialogs.at(-1);
    assert.equal(dialog.options.defaultPath, 'new-inventory.sqlite');
    dialog.resolve(result);
    assert.equal(await pending, null);
  }
  assert.deepEqual(context.actions, []);
});

test('одновременно доступен только один диалог создания, открытия или переноса базы', async () => {
  const channels = [CHANNELS.CREATE_DATABASE, CHANNELS.OPEN_DATABASE, CHANNELS.RELOCATE_DATABASE];
  const context = databaseDialogs();
  for (const channel of channels) {
    const pending = context.invoke(channel);
    const count = context.dialogs.length;
    for (const blocked of channels) assert.equal(await context.invoke(blocked), null);
    assert.equal(context.dialogs.length, count);
    context.dialogs.at(-1).resolve({ canceled: true, filePaths: [], filePath: undefined });
    assert.equal(await pending, null);
  }
  assert.deepEqual(context.actions, []);
});

test('результат создания не применяется после закрытия или замены окна', async () => {
  for (const invalidation of ['closed', 'replaced']) {
    const context = databaseDialogs();
    const pending = context.invoke(CHANNELS.CREATE_DATABASE);
    if (invalidation === 'closed') context.window.isDestroyed = () => true;
    else context.replaceWindow();
    context.dialogs[0].resolve({ canceled: false, filePath: 'chosen.sqlite' });
    assert.equal(await pending, null);
    assert.deepEqual(context.actions, []);
  }
});

test('ошибка создания показана пользователю и не блокирует следующий выбор базы', async () => {
  const context = databaseDialogs();
  context.services.createDatabase = () => { throw new CatalogError('Файл уже существует.'); };
  const pending = context.invoke(CHANNELS.CREATE_DATABASE);
  context.dialogs[0].resolve({ canceled: false, filePath: 'existing.sqlite' });
  await assert.rejects(pending, /Файл уже существует/);
  const next = context.invoke(CHANNELS.OPEN_DATABASE);
  context.dialogs[1].resolve({ canceled: false, filePaths: ['valid.sqlite'] });
  assert.deepEqual(await next, { databasePath: 'valid.sqlite' });
  assert.deepEqual(context.actions, [{ operation: 'openDatabase', path: 'valid.sqlite' }]);
});
