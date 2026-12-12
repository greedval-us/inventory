import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createApplicationServices } from '../../src/main/createApplicationServices.js';
import { CatalogError } from '../../src/shared/catalogError.js';

function fixture(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'inventory-create-')));
  const userData = join(root, 'profile');
  const apps = [];
  const start = () => {
    const app = createApplicationServices({ userData, name: 'Inventory', version: '1' });
    apps.push(app);
    return app;
  };
  t.after(() => {
    for (const app of apps) app.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { root, userData, start };
}

test('создаёт чистую базу и сохраняет независимые данные, настройки и вложения при переключении', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const original = app.info.databasePath;
  const table = app.catalog.createTable({ name: 'Первая база', fields: [{ label: 'Файл', type: 'files' }] });
  const collection = app.catalog.saveCollection({ name: 'Коллекция', tableIds: [table.id] });
  const source = join(root, 'original.txt');
  writeFileSync(source, 'Вложение первой базы');
  const files = await app.attachments.stage({ tableId: table.id, fieldKey: 'f_1' }, [source]);
  app.catalog.saveRecord({ tableId: table.id, values: { f_1: files } });
  app.settings.setTheme('dark');
  const originalFolder = (await app.attachments.location()).folder;
  const target = join(dirname(original), 'Новая база #45%.sqlite');

  assert.equal((await app.createDatabase(target)).databasePath, target);
  assert.equal(app.databaseRevision, 1);
  assert.deepEqual(app.catalog.listTables(), []);
  assert.deepEqual(app.catalog.listCollections(), []);
  assert.equal(app.catalog.searchRecords().total, 0);
  assert.equal(app.settings.getTheme(), 'system');
  assert.notEqual((await app.attachments.location()).folder, originalFolder);
  assert.throws(() => app.attachments.describe(files[0].id), CatalogError);
  const second = app.catalog.createTable({ name: 'Вторая база', fields: [{ label: 'Метка', type: 'text' }] });
  app.catalog.saveRecord({ tableId: second.id, values: { f_1: 'Только во второй' } });
  app.settings.setTheme('light');
  app.close();

  const restarted = start();
  assert.equal(restarted.info.databasePath, target);
  assert.equal(restarted.catalog.searchRecords().rows[0].values.f_1, 'Только во второй');
  await restarted.openDatabase(original);
  assert.deepEqual(restarted.catalog.listTables().map(item => item.name), ['Первая база']);
  assert.equal(restarted.catalog.listCollections()[0].id, collection.id);
  assert.equal(restarted.settings.getTheme(), 'dark');
  assert.equal((await restarted.attachments.location()).folder, originalFolder);
  const restored = join(root, 'restored.txt');
  await restarted.attachments.download(files[0].id, restored);
  assert.equal(readFileSync(restored, 'utf8'), 'Вложение первой базы');
  await restarted.openDatabase(target);
  assert.deepEqual(restarted.catalog.listTables().map(item => item.name), ['Вторая база']);
  assert.equal(restarted.settings.getTheme(), 'light');
  assert.equal(restarted.catalog.searchRecords().total, 1);
});

test('создание не заменяет существующие файлы и служебные журналы SQLite', async t => {
  const { root, start } = fixture(t);
  const app = start();
  app.settings.setTheme('dark');
  const original = app.info.databasePath;
  await assert.rejects(app.createDatabase(original), CatalogError);
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const directory = join(root, 'collision' + suffix);
    mkdirSync(directory);
    const target = join(directory, 'another.sqlite');
    writeFileSync(target + suffix, 'Существующие данные');
    await assert.rejects(app.createDatabase(target), CatalogError);
    assert.equal(readFileSync(target + suffix, 'utf8'), 'Существующие данные');
    assert.deepEqual(readdirSync(directory), ['another.sqlite' + suffix]);
    assert.equal(app.info.databasePath, original);
    assert.equal(app.databaseRevision, 0);
    assert.equal(app.settings.getTheme(), 'dark');
  }
});

test('ошибка сохранения пути отменяет создание и оставляет текущую базу рабочей', async t => {
  const { root, userData, start } = fixture(t);
  const app = start();
  app.settings.setTheme('dark');
  const original = app.info.databasePath;
  const config = join(userData, 'database-location.json');
  mkdirSync(config);
  const directory = join(root, 'new');
  mkdirSync(directory);
  const target = join(directory, 'empty.sqlite');
  await assert.rejects(app.createDatabase(target), CatalogError);
  assert.deepEqual(readdirSync(directory), []);
  assert.equal(app.info.databasePath, original);
  assert.equal(app.databaseRevision, 0);
  assert.equal(app.settings.getTheme(), 'dark');
  rmSync(config, { recursive: true });
  assert.equal((await app.createDatabase(target)).databasePath, target);
});

test('создаёт базу, даже если текущий файл недоступен или настройка пути повреждена', async t => {
  const { root, userData, start } = fixture(t);
  const app = start();
  app.settings.setTheme('dark');
  const original = app.info.databasePath;
  await app.openDatabase(original);
  app.close();
  renameSync(original, original + '.backup');
  const missing = start();
  assert.throws(() => missing.catalog.listTables(), CatalogError);
  const target = join(root, 'available.sqlite');
  await missing.createDatabase(target);
  assert.equal(existsSync(original), false);
  assert.deepEqual(missing.catalog.listTables(), []);
  missing.close();
  writeFileSync(join(userData, 'database-location.json'), '{broken');
  const damaged = start();
  assert.equal(damaged.info.databasePath, null);
  await damaged.createDatabase(join(root, 'recovered.sqlite'));
  assert.deepEqual(damaged.catalog.listTables(), []);
});
