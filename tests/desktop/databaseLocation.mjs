import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { dialog } from 'electron';

export const databasePhases = ['databaseRelocate', 'databaseReopen', 'databaseRestored'];
const tableName = 'Проверка размещения базы';
const originalRecord = 'До смены папки';
const copyRecord = 'Только в новой базе';
const freshTableName = 'Раздел чистой базы';
const freshRecord = 'Запись отдельной базы';

export function databaseFiles(profile) {
  const directory = resolve(profile);
  assert.equal(dirname(directory), resolve(tmpdir()), 'Database location tests require a temporary profile');
  const folder = join(directory, 'Выбранная папка');
  return {
    folder, original: join(directory, 'data', 'inventory.sqlite'),
    copy: join(folder, 'inventory.sqlite'), fresh: join(folder, 'Чистая база #2.sqlite'),
  };
}

export async function checkDatabaseLocation(window, evaluate, waitFor, profile, phase) {
  const files = databaseFiles(profile);
  const input = 'document.querySelector(\'main input[name="databasePath"]\')';
  const pathInSettings = file => waitFor(input + '?.value === ' + JSON.stringify(file));
  const button = action => 'document.querySelector(' + JSON.stringify('[data-action="' + action + '"]') + ')';
  const current = () => evaluate('window.inventory.getInfo().then(info => info.databasePath)');
  const table = () => evaluate('window.inventory.listTables().then(list => list.find(t => t.name === ' + JSON.stringify(tableName) + '))');
  async function records() {
    const section = await table();
    assert.ok(section, 'Missing test section in selected database');
    const result = await evaluate('window.inventory.searchRecords({tableId:' + section.id + '})');
    return result.rows.map(row => row.values.f_1).sort();
  }
  async function addRecord(id, value) {
    await evaluate('window.inventory.saveRecord(' + JSON.stringify({ tableId: id, values: { f_1: value } }) + ')');
  }
  async function settings() {
    await evaluate('document.querySelector(\'a[href="#/settings"]\').click()');
    await waitFor(input + '?.value');
  }
  async function theme(value) {
    await waitFor('document.querySelector(' + JSON.stringify('input[name="theme"][value="' + value + '"]:enabled') + ')?.checked');
    assert.equal(await evaluate('window.inventory.getTheme()'), value);
    assert.equal(await evaluate('document.documentElement.dataset.theme'), value);
  }
  async function section(id, name, record, absentName, absentRecord) {
    const link = 'document.querySelector(' + JSON.stringify('nav a[href="#/sections/' + id + '"]') + ')';
    await evaluate('document.querySelector(\'nav a[href="#/"]\').click()');
    await waitFor(link + '?.textContent.includes(' + JSON.stringify(name) + ')');
    assert.equal(await evaluate('document.querySelector("nav").textContent.includes(' + JSON.stringify(absentName) + ')'), false);
    await evaluate(link + '.click()');
    await waitFor('document.querySelector("main h1")?.textContent === ' + JSON.stringify(name));
    await waitFor('document.querySelector(".record-grid tbody")?.textContent.includes(' + JSON.stringify(record) + ')');
    assert.equal(await evaluate('document.querySelector("main").textContent.includes(' + JSON.stringify(absentRecord) + ')'), false);
  }

  // Replace only the Windows picker. The button, preload, IPC, SQLite and renderer reload are real.
  const nativeOpenDialog = dialog.showOpenDialog;
  const nativeSaveDialog = dialog.showSaveDialog;
  let answer;
  function respond(kind, parent, options) {
    assert.ok(answer, 'Unexpected native file picker');
    const { path, picked } = answer;
    answer = null;
    picked({ kind, parent, properties: options.properties });
    return kind === 'save' ? { canceled: !path, filePath: path || undefined }
      : { canceled: !path, filePaths: path ? [path] : [] };
  }
  dialog.showOpenDialog = async (parent, options) => respond('open', parent, options);
  dialog.showSaveDialog = async (parent, options) => respond('save', parent, options);
  async function choose(action, path, expected) {
    const control = button(action);
    await waitFor(control + '?.matches(":enabled")');
    const expectedKind = action === 'create-database' ? 'save' : 'open';
    const picked = new Promise(resolve => { answer = { path, picked: resolve }; });
    const reloaded = path && once(window.webContents, 'did-finish-load', { signal: AbortSignal.timeout(8000) });
    const [options] = await Promise.all([picked, reloaded, evaluate(control + '.click()')]);
    assert.equal(options.parent, window);
    assert.equal(options.kind, expectedKind, 'Expected native ' + expectedKind + ' picker');
    if (expectedKind === 'open') {
      const expectedProperty = action === 'relocate-database' ? 'openDirectory' : 'openFile';
      assert.ok(options.properties.includes(expectedProperty), 'Expected native ' + expectedProperty + ' picker');
    }
    await waitFor(control + '?.matches(":enabled")');
    await pathInSettings(expected);
    assert.equal(await current(), expected);
  }
  try {
    const active = phase === 'databaseReopen' ? files.copy : files.original;
    await pathInSettings(active);
    if (phase === 'databaseRelocate') {
      const source = await evaluate('window.inventory.createTable(' + JSON.stringify({
        name: tableName, fields: [{ label: 'Метка', type: 'text' }],
      }) + ')');
      await addRecord(source.id, originalRecord);
      await section(source.id, tableName, originalRecord, freshTableName, freshRecord);
      await settings();
      const originalTables = await evaluate('window.inventory.listTables()');
      const originalCollections = await evaluate('window.inventory.listCollections()');
      await choose('relocate-database', null, files.original);
      await choose('open-database', null, files.original);
      await choose('create-database', null, files.original);
      assert.deepEqual(await records(), [originalRecord]);
      mkdirSync(files.folder);
      // The renderer must still reload when it cannot persist the success notice.
      await evaluate(`Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; true`);
      await choose('create-database', files.fresh, files.fresh);
      await theme('system');
      assert.deepEqual(await evaluate('window.inventory.getAppearance()'), {
        designTheme: 'standard', fontSize: 14, fontFamily: 'system', primaryColor: null, secondaryColor: null,
      });
      for (const method of ['listTables', 'listCollections']) {
        assert.deepEqual(await evaluate('window.inventory.' + method + '()'), []);
      }
      for (const method of ['listTableSorts', 'listColumnWidths']) {
        assert.deepEqual(await evaluate('window.inventory.' + method + '()'), {});
      }
      assert.equal(await evaluate('window.inventory.searchRecords().then(result => result.total)'), 0);
      await evaluate('document.querySelector(\'nav a[href="#/"]\').click()');
      await waitFor('document.querySelector(".first-section h2")?.textContent === "Создайте первый раздел"');
      assert.equal(await evaluate('document.querySelectorAll(\'nav a[href^="#/sections/"]:not([href="#/sections/new"])\').length'), 0);
      assert.equal(await evaluate('document.querySelector("main").textContent.includes(' + JSON.stringify(originalRecord) + ')'), false);
      const fresh = await evaluate('window.inventory.createTable(' + JSON.stringify({
        name: freshTableName, fields: [{ label: 'Метка', type: 'text' }],
      }) + ')');
      await addRecord(fresh.id, freshRecord);
      await settings();
      await evaluate('document.querySelector(\'input[name="theme"][value="light"]\').click()');
      await theme('light');
      await section(fresh.id, freshTableName, freshRecord, tableName, originalRecord);
      await settings();
      await choose('open-database', files.original, files.original);
      await theme('dark');
      assert.deepEqual(await evaluate('window.inventory.listTables()'), originalTables);
      assert.deepEqual(await evaluate('window.inventory.listCollections()'), originalCollections);
      await section(source.id, tableName, originalRecord, freshTableName, freshRecord);
      await settings();
      await choose('open-database', files.fresh, files.fresh);
      await theme('light');
      assert.deepEqual((await evaluate('window.inventory.listTables()')).map(item => item.name), [freshTableName]);
      assert.deepEqual(await evaluate('window.inventory.listCollections()'), []);
      await section(fresh.id, freshTableName, freshRecord, tableName, originalRecord);
      await settings();
      await choose('open-database', files.original, files.original);
      await theme('dark');
      assert.deepEqual(await records(), [originalRecord]);
      await choose('relocate-database', files.folder, files.copy);
      assert.deepEqual(await records(), [originalRecord]);
      await addRecord(source.id, copyRecord);
      assert.deepEqual(await records(), [originalRecord, copyRecord].sort());
    } else {
      if (phase === 'databaseReopen') {
        assert.deepEqual(await records(), [originalRecord, copyRecord].sort());
        await choose('open-database', files.original, files.original);
      }
      assert.deepEqual(await records(), [originalRecord]);
    }
  } finally {
    dialog.showOpenDialog = nativeOpenDialog;
    dialog.showSaveDialog = nativeSaveDialog;
  }
}
