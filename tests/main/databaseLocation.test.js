import assert from 'node:assert/strict';
import {
  copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import fsPromises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createApplicationServices } from '../../src/main/createApplicationServices.js';
import { APPLICATION_ID } from '../../src/main/database/migrate.js';
import { migrations } from '../../src/main/database/migrations.js';
import { CatalogError } from '../../src/shared/catalogError.js';

function fixture(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'inventory-location-')));
  const userData = join(root, 'profile');
  const instances = [];
  function start() {
    const app = createApplicationServices({ userData, name: 'Inventory', version: '1' });
    instances.push(app);
    return app;
  }
  function folder(name) {
    const path = join(root, name);
    mkdirSync(path);
    return path;
  }
  t.after(() => {
    for (const app of instances) app.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { userData, root, start, folder };
}

test('перенос копирует согласованный снимок с WAL, сохраняет путь и оставляет независимый оригинал', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const source = app.info.databasePath;
  const table = app.catalog.createTable({ name: 'Диски', fields: [{ label: 'Марка', type: 'text' }] });
  const reader = new DatabaseSync(source, { readOnly: true });
  const destination = folder('Данные #45%');
  const target = join(destination, 'inventory.sqlite');
  try {
    reader.exec('BEGIN; SELECT * FROM catalog_records;');
    const record = app.catalog.saveRecord({ tableId: table.id, values: { f_1: 'Марка 245' } });
    app.settings.setTheme('dark');
    assert.ok(existsSync(source + '-wal'));
    assert.equal((await app.relocateDatabase(destination)).databasePath, target);
    assert.deepEqual(await app.relocateDatabase(destination), app.info);
    assert.deepEqual(app.catalog.searchRecords({ query: '245' }).rows, [record]);
    assert.equal(app.settings.getTheme(), 'dark');
  } finally {
    reader.close();
  }
  app.close();
  const next = start();
  assert.equal(next.info.databasePath, target);
  assert.equal(next.catalog.searchRecords().total, 1);
  next.settings.setTheme('light');
  next.catalog.deleteTable({ id: table.id });
  assert.equal((await next.openDatabase(source)).databasePath, source);
  assert.equal(next.catalog.searchRecords().total, 1);
  assert.equal(next.settings.getTheme(), 'dark');
  next.close();
  const original = start();
  assert.equal(original.info.databasePath, source);
  assert.equal((await original.openDatabase(target)).databasePath, target);
  assert.equal(original.settings.getTheme(), 'light');
  assert.deepEqual(original.catalog.listTables(), []);
});

test('запись после создания снимка отменяет переключение и не теряется при повторном переносе', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const source = app.info.databasePath;
  const destination = folder('Копия');
  app.settings.setTheme('light');
  const link = fsPromises.link;
  const publication = t.mock.method(fsPromises, 'link', async (temporary, target) => {
    app.settings.setTheme('dark');
    return link(temporary, target);
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(app.relocateDatabase(destination), /Данные изменились/);
  } finally {
    publication.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(app.info.databasePath, source);
  assert.equal(app.settings.getTheme(), 'dark');
  assert.equal(app.databaseRevision, 0);
  assert.deepEqual(readdirSync(destination), []);
  await app.relocateDatabase(destination);
  assert.equal(app.settings.getTheme(), 'dark');
});

test('незавершённая запись из второго соединения не позволяет опубликовать устаревший снимок', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const source = app.info.databasePath;
  const destination = folder('Перенос');
  app.settings.setTheme('light');
  const writer = new DatabaseSync(source);
  try {
    writer.exec("BEGIN IMMEDIATE; UPDATE app_settings SET value = 'dark' WHERE key = 'theme'");
    await assert.rejects(app.relocateDatabase(destination), /База занята/);
    assert.equal(app.info.databasePath, source);
    assert.deepEqual(readdirSync(destination), []);
    writer.exec('COMMIT');
  } finally { writer.close(); }
  await app.relocateDatabase(destination);
  assert.equal(app.settings.getTheme(), 'dark');
});

test('закрытие программы в процессе переноса не меняет путь базы', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const source = app.info.databasePath;
  const destination = folder('Выход');
  app.settings.setTheme('dark');
  const transfer = app.relocateDatabase(destination);
  app.close();
  await assert.rejects(transfer, CatalogError);
  assert.deepEqual(readdirSync(destination), []);
  const next = start();
  assert.equal(next.info.databasePath, source);
  assert.equal(next.settings.getTheme(), 'dark');
});

test('открывает актуальную базу, пока другое соединение пишет в WAL', async t => {
  const { start } = fixture(t);
  const app = start();
  app.settings.setTheme('dark');
  const path = app.info.databasePath;
  await app.openDatabase(path);
  app.close();

  const writer = new DatabaseSync(path);
  try {
    writer.exec("BEGIN IMMEDIATE; UPDATE app_settings SET value = 'light' WHERE key = 'theme'");
    const reader = start();
    assert.equal(reader.settings.getTheme(), 'dark');
    writer.exec('COMMIT');
    assert.equal(reader.settings.getTheme(), 'light');
  } finally {
    writer.close();
  }
});

test('избегает замены файлов, журналов и активной базы под другим именем', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  app.settings.setTheme('dark');
  const source = app.info.databasePath;
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const destination = folder('collision' + suffix);
    const name = 'inventory.sqlite' + suffix;
    writeFileSync(join(destination, name), 'Существующие данные');
    await assert.rejects(app.relocateDatabase(destination), CatalogError);
    assert.deepEqual(readdirSync(destination), [name]);
    assert.equal(readFileSync(join(destination, name), 'utf8'), 'Существующие данные');
    assert.equal(app.info.databasePath, source);
  }
  const alias = folder('alias');
  linkSync(source, join(alias, 'inventory.sqlite'));
  assert.equal((await app.relocateDatabase(alias)).databasePath, source);
  assert.equal((await app.openDatabase(join(alias, 'inventory.sqlite'))).databasePath, source);
  assert.equal(app.settings.getTheme(), 'dark');
});

test('при переносе не заменяет оборванную ссылку в папке назначения', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const links = folder('links');
  const detached = folder('detached');
  const dangling = join(links, 'inventory.sqlite');
  try {
    symlinkSync(detached, dangling, 'junction');
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') return t.skip('Нет разрешения на создание ссылок.');
    throw error;
  }
  rmSync(detached, { recursive: true });
  await assert.rejects(app.relocateDatabase(links), CatalogError);
  assert.ok(lstatSync(dangling).isSymbolicLink());
  assert.equal(existsSync(detached), false);
});

test('явное открытие отклоняет пустые, чужие и отсутствующие файлы без изменений на диске', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const selected = folder('existing');
  const foreign = join(selected, 'foreign.sqlite');
  const db = new DatabaseSync(foreign);
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE foreign_data (value TEXT);');
  db.close();
  const empty = join(selected, 'empty.db');
  writeFileSync(empty, '');
  const invalid = join(selected, 'notes.txt');
  writeFileSync(invalid, 'Записи пользователя');
  const contents = new Map(readdirSync(selected).map(name => [name, readFileSync(join(selected, name))]));
  for (const file of [foreign, empty, invalid, join(selected, 'missing.sqlite'), selected, app.info.databasePath]) {
    await assert.rejects(app.openDatabase(file), CatalogError);
  }
  assert.equal(existsSync(app.info.databasePath), false);
  assert.deepEqual(readdirSync(selected), [...contents.keys()]);
  for (const [name, bytes] of contents) assert.deepEqual(readFileSync(join(selected, name)), bytes);
  const defaultFile = app.info.databasePath;
  mkdirSync(dirname(defaultFile), { recursive: true });
  writeFileSync(defaultFile, '');
  await assert.rejects(app.openDatabase(defaultFile), CatalogError);
  assert.equal(readFileSync(defaultFile).length, 0);
});

test('после отключения диска открывает приложение для выбора базы и не создаёт потерянный файл', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const source = app.info.databasePath;
  app.settings.setTheme('dark');
  const destination = folder('disk');
  const target = (await app.relocateDatabase(destination)).databasePath;
  app.close();
  renameSync(destination, destination + '-offline');
  const next = start();
  assert.equal(next.info.databasePath, target);
  assert.throws(() => next.settings.getTheme(), CatalogError);
  assert.throws(() => next.catalog.listTables(), CatalogError);
  assert.equal(existsSync(destination), false);
  assert.equal((await next.openDatabase(source)).databasePath, source);
  assert.equal(next.settings.getTheme(), 'dark');
});

test('запоминает явный выбор исходного пути и отклоняет базу с повреждённой схемой', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const source = app.info.databasePath;
  app.settings.setTheme('dark');
  assert.equal((await app.openDatabase(source)).databasePath, source);
  app.close();
  renameSync(source, source + '.backup');
  const next = start();
  assert.throws(() => next.settings.getTheme(), CatalogError);
  assert.equal(existsSync(source), false);
  renameSync(source + '.backup', source);
  const target = (await next.relocateDatabase(folder('other'))).databasePath;
  await next.openDatabase(source);
  const damaged = new DatabaseSync(target);
  damaged.exec('DROP TABLE catalog_column_widths');
  damaged.close();
  await assert.rejects(next.openDatabase(target), CatalogError);
  assert.equal(next.info.databasePath, source);
  assert.equal(next.settings.getTheme(), 'dark');
});

test('перед переключением проверяет таблицу каждого раздела и столбцы обычных полей, исключая вложения', async t => {
  const { start, folder, userData } = fixture(t);
  const app = start();
  const original = app.info.databasePath;
  app.settings.setTheme('dark');
  const directory = folder('copies');
  const valid = join(directory, 'valid.sqlite');
  await app.createDatabase(valid);
  const file = { label: 'Фото', type: 'files' };
  app.catalog.createTable({ name: 'Фото', fields: [file] });
  const mixed = app.catalog.createTable({ name: 'Приборы', fields: [file, { label: 'Номер', type: 'text' }] });
  const record = app.catalog.saveRecord({ tableId: mixed.id, values: { f_2: '001' } });
  await app.openDatabase(original);
  await app.openDatabase(valid);
  assert.deepEqual(app.catalog.searchRecords().rows, [record]);
  await app.openDatabase(original);

  const config = join(userData, 'database-location.json');
  const saved = readFileSync(config, 'utf8');
  const invalid = join(directory, 'invalid.sqlite');
  for (const damage of [
    'DROP TABLE inventory_1',
    'ALTER TABLE inventory_2 DROP COLUMN f_2',
    'ALTER TABLE inventory_2 RENAME COLUMN id TO lost_id',
    "UPDATE catalog_tables SET fields = json_set(fields, '$[1].type', 'number') WHERE id = 2",
    "UPDATE catalog_tables SET fields = json_set(fields, '$[0].key', 'f_2') WHERE id = 2",
    "UPDATE catalog_tables SET fields = json_set(fields, '$[0].fileKind', 'unknown') WHERE id = 2",
    "UPDATE catalog_tables SET fields = json_set(fields, '$[1].type', 'select') WHERE id = 2",
    "UPDATE catalog_tables SET fields = json_set(fields, '$[1].type', 'select', '$[1].options', json('[7]')) WHERE id = 2",
    "UPDATE catalog_tables SET fields = json_set(fields, '$[1].type', 'select', '$[1].options', json('[]')) WHERE id = 2",
    "UPDATE catalog_tables SET fields = json_set(fields, '$[1].required', 'no') WHERE id = 2",
    "UPDATE catalog_tables SET fields = json_remove(fields, '$[1].label') WHERE id = 2",
  ]) {
    copyFileSync(valid, invalid);
    const db = new DatabaseSync(invalid);
    try { db.exec(damage); } finally { db.close(); }
    await assert.rejects(app.openDatabase(invalid), CatalogError, damage);
    assert.equal(app.info.databasePath, original);
    assert.equal(app.settings.getTheme(), 'dark');
    assert.equal(readFileSync(config, 'utf8'), saved);
  }
});

test('при повторном запуске проверяет разделы базы по умолчанию и позволяет выбрать другой файл', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  app.catalog.createTable({ name: 'Склад', fields: [{ label: 'Код', type: 'text' }] });
  const path = app.info.databasePath;
  app.close();
  const damaged = new DatabaseSync(path);
  try { damaged.exec('DROP TABLE inventory_1'); } finally { damaged.close(); }
  const next = start();
  assert.throws(() => next.catalog.listTables(), CatalogError);
  await next.createDatabase(join(folder('replacement'), 'new.sqlite'));
  assert.deepEqual(next.catalog.listTables(), []);
});

test('повреждение раздела старой базы откатывает миграцию до выбора файла', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const original = app.info.databasePath;
  const file = join(folder('legacy'), 'old.sqlite');
  const legacy = new DatabaseSync(file);
  try {
    for (const migration of migrations.slice(0, 2)) legacy.exec(migration);
    legacy.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = 2;
      INSERT INTO catalog_tables VALUES (7, 'Склад', 'склад', '[{"key":"f_1","label":"Код","type":"text"}]');`);
  } finally { legacy.close(); }
  await assert.rejects(app.openDatabase(file), CatalogError);
  assert.equal(app.info.databasePath, original);
  const repaired = new DatabaseSync(file);
  try {
    assert.equal(repaired.prepare('PRAGMA user_version').get().user_version, 2);
    repaired.exec('CREATE TABLE inventory_7 (id INTEGER PRIMARY KEY REFERENCES catalog_records(id) ON DELETE CASCADE, f_1 TEXT) STRICT');
  } finally { repaired.close(); }
  await app.openDatabase(file);
  const row = app.catalog.saveRecord({ tableId: 7, values: { f_1: '007' } });
  assert.deepEqual(app.catalog.searchRecords().rows, [row]);
});

test('сбой записи выбранного пути отменяет переключение и позволяет повторить перенос', async t => {
  const { start, folder, userData } = fixture(t);
  const app = start();
  const source = app.info.databasePath;
  app.settings.setTheme('dark');
  const config = join(userData, 'database-location.json');
  mkdirSync(config);
  const dest = folder('new-location');
  await assert.rejects(app.relocateDatabase(dest), CatalogError);
  assert.equal(app.info.databasePath, source);
  assert.equal(app.settings.getTheme(), 'dark');
  assert.deepEqual(readdirSync(dest), []);
  assert.deepEqual(readdirSync(userData).sort(), ['data', 'database-location.json']);
  rmSync(config, { recursive: true });
  assert.equal((await app.relocateDatabase(dest)).databasePath, join(dest, 'inventory.sqlite'));
  app.close();
  writeFileSync(config, '{broken');
  const damaged = start();
  assert.equal(damaged.info.databasePath, null);
  assert.throws(() => damaged.catalog.listTables(), CatalogError);
  assert.equal((await damaged.openDatabase(source)).databasePath, source);
  assert.equal(damaged.settings.getTheme(), 'dark');
});
