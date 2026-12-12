import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createApplicationServices } from '../../src/main/createApplicationServices.js';
import { createPhotoProtocol } from '../../src/main/windows/photoProtocol.js';
import { CatalogError } from '../../src/shared/catalogError.js';

function fixture(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'inventory-files-')));
  const instances = [];
  function start() {
    const services = createApplicationServices({ userData: join(root, 'profile'), name: 'Inventory', version: '1' });
    instances.push(services);
    return services;
  }
  function folder(name) {
    const directory = join(root, name);
    mkdirSync(directory);
    return directory;
  }
  t.after(() => {
    instances.forEach(app => app.close());
    rmSync(root, { recursive: true, force: true });
  });
  return { root, start, folder };
}

function setup(app) {
  const table = app.catalog.createTable({ name: 'Техника', fields: [{ type: 'files', fileKind: 'image', label: 'Фото' }] });
  return { tableId: table.id, fieldKey: table.fields[0].key };
}

function copyStorage(source, parent) {
  const target = join(parent, basename(source));
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(source)) copyFileSync(join(source, name), join(target, name));
  return target;
}

test('копия одной записи получает независимые фото и документы с сохранением порядка', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const { id: tableId } = app.catalog.createTable({ name: 'Акты', fields: [
    { type: 'files', fileKind: 'image', label: 'Фото' }, { type: 'files', label: 'Документы' },
  ] });
  const first = join(root, 'первый.png');
  const second = join(root, 'второй.png');
  const pdf = join(root, 'акт.pdf');
  for (const path of [first, second, pdf]) writeFileSync(path, basename(path));
  const photos = await app.attachments.stage({ tableId, fieldKey: 'f_1' }, [second, first]);
  const docs = await app.attachments.stage({ tableId, fieldKey: 'f_2' }, [pdf]);
  const source = app.catalog.saveRecord({ tableId, values: { f_1: photos, f_2: docs } });
  const [other] = await app.attachments.stage({ tableId, fieldKey: 'f_2' }, [pdf]);
  app.catalog.saveRecord({ tableId, values: { f_2: [other] } });
  rmSync(join((await app.attachments.location()).folder, other.id + '.blob'));

  const copy = await app.catalog.copyRecord({ tableId, id: source.id });
  app.catalog.deleteRecord({ tableId, id: source.id });
  const [row] = app.catalog.searchRecords({ tableId, query: 'второй' }).rows;
  assert.equal(row.id, copy.id);
  for (const key of ['f_1', 'f_2']) {
    assert.deepEqual(row.values[key].map(file => file.name), source.values[key].map(file => file.name));
    for (const [index, file] of row.values[key].entries()) {
      assert.notEqual(file.id, source.values[key][index].id);
      assert.equal(file.size, source.values[key][index].size);
      const path = join(root, 'скачано');
      await app.attachments.download(file.id, path);
      assert.equal(readFileSync(path, 'utf8'), file.name);
    }
  }
});

test('при недоступном вложении копия записи и уже скопированные файлы удаляются', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const owner = setup(app);
  const path = join(root, 'кадр.png');
  writeFileSync(path, 'фото');
  const photos = await app.attachments.stage(owner, [path, path]);
  const source = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: photos } });
  const folder = (await app.attachments.location()).folder;
  rmSync(join(folder, photos[1].id + '.blob'));
  const before = readdirSync(folder).sort();

  await assert.rejects(app.catalog.copyRecord({ tableId: owner.tableId, id: source.id }), /Файл вложения отсутствует/);
  assert.deepEqual(app.catalog.searchRecords().rows, [source]);
  assert.deepEqual(readdirSync(folder).sort(), before);
});

test('полная копия создаёт независимые файлы и откатывает незаконченный перенос', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const owner = setup(app);
  const file = join(root, 'кадр.png');
  const photos = [];
  for (const contents of ['первый', 'второй']) {
    writeFileSync(file, contents);
    photos.push(...await app.attachments.stage(owner, [file]));
  }
  const original = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: photos } });
  const request = { sourceId: owner.tableId, name: 'Архив', includeRecords: true };
  const storage = (await app.attachments.location()).folder;
  const missing = join(storage, photos[1].id + '.blob');
  renameSync(missing, missing + '.backup');
  const before = readdirSync(storage).sort();
  await assert.rejects(app.catalog.copyTableStructure({ ...request, name: 'техника' }), /уже существует/);
  await assert.rejects(app.catalog.copyTableStructure({ ...request, collectionId: 999 }), /Коллекция не найдена/);
  await assert.rejects(app.catalog.copyTableStructure(request), /Файл вложения отсутствует/);
  assert.deepEqual(readdirSync(storage).sort(), before);
  assert.equal(app.catalog.listTables().length, 1);
  renameSync(missing + '.backup', missing);
  const copy = await app.catalog.copyTableStructure(request);
  const [record] = app.catalog.searchRecords({ tableId: copy.id, query: 'кадр' }).rows;
  assert.notEqual(record.id, original.id);
  assert.deepEqual(record.values.f_1.map(({ name, size }) => ({ name, size })), photos.map(({ name, size }) => ({ name, size })));
  assert.ok(record.values.f_1.every(file => !photos.some(photo => photo.id === file.id)));
  app.catalog.deleteTable({ id: owner.tableId });
  const data = record.values.f_1.map(({ id }) => {
    const { path } = app.attachments.photoSource({ tableId: copy.id, fieldKey: 'f_1', recordId: record.id, id });
    return readFileSync(path, 'utf8');
  });
  assert.deepEqual(data, ['первый', 'второй']);
  app.catalog.deleteTable({ id: copy.id });
  assert.deepEqual(readdirSync(storage), ['.inventory-storage.json']);
});

test('изменение вложений во время полной копии отменяет её без оставшихся файлов', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const owner = setup(app);
  const path = join(root, 'кадр.png');
  writeFileSync(path, 'данные');
  const [photo] = await app.attachments.stage(owner, [path]);
  const row = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [photo] } });
  const [added] = await app.attachments.stage({ ...owner, recordId: row.id }, [path]);
  const request = { sourceId: owner.tableId, name: 'Архив', includeRecords: true };
  const copying = app.catalog.copyTableStructure(request);
  app.catalog.saveRecord({ tableId: owner.tableId, id: row.id, values: { f_1: [photo, added] } });
  await assert.rejects(copying, /Вложения раздела изменились/);
  assert.equal(app.catalog.listTables().length, 1);
  assert.deepEqual(readdirSync((await app.attachments.location()).folder).sort(),
    ['.inventory-storage.json', photo.id + '.blob', added.id + '.blob'].sort());
  const copy = await app.catalog.copyTableStructure(request);
  assert.equal(app.catalog.searchRecords({ tableId: copy.id }).rows[0].values.f_1.length, 2);
});

test('если Windows удерживает файл неудачной копии, её маркер остаётся для восстановления', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const owner = setup(app);
  const path = join(root, 'кадр.png');
  writeFileSync(path, 'данные');
  const [photo] = await app.attachments.stage(owner, [path]);
  app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [photo] } });
  const storage = (await app.attachments.location()).folder;
  let locked;
  const unlink = fs.unlinkSync;
  try {
    t.mock.method(fsPromises, 'open', async file => {
      locked = file;
      throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    });
    t.mock.method(fs, 'unlinkSync', file => {
      if (file === locked) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      return unlink(file);
    });
    syncBuiltinESMExports();
    await assert.rejects(app.catalog.copyTableStructure({ sourceId: owner.tableId, name: 'Архив', includeRecords: true }), CatalogError);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.equal(app.catalog.listTables().length, 1);
  assert.ok(existsSync(locked));
  assert.ok(existsSync(join(storage, 'draft-' + process.pid + '-' + basename(locked, '.blob'))));
});

test('просмотр принадлежит фото-полю и записи, включая несохранённые вложения', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const table = app.catalog.createTable({ name: 'Раздел', fields: [
    { type: 'files', fileKind: 'image', label: 'Фото' },
    { type: 'files', fileKind: 'image', label: 'Обложка' },
    { type: 'files', fileKind: 'any', label: 'Файлы' },
  ] });
  const path = join(root, 'фото.png');
  writeFileSync(path, Buffer.from('89504e470d0a1a0a', 'hex'));
  const owner = { tableId: table.id, fieldKey: 'f_1', recordId: null };
  const files = { ...owner, fieldKey: 'f_3' };
  const [photo] = await app.attachments.stage(owner, [path]);
  const [download] = await app.attachments.stage(files, [path]);
  const window = { isDestroyed: () => false };
  const protocol = createPhotoProtocol(app, () => window);
  const read = url => protocol.respond({ url, method: 'GET' });
  const draft = { ...owner, id: photo.id };
  const draftUrl = await protocol.preview(draft);
  assert.match(draftUrl, /^inventory-photo:\/\/preview\/[0-9a-f-]{36}$/);
  const response = await read(draftUrl);
  assert.equal(response.statusCode, 200);
  const chunks = [];
  for await (const chunk of response.data) chunks.push(chunk);
  assert.deepEqual(Buffer.concat(chunks), readFileSync(path));
  const other = app.catalog.saveRecord({ tableId: table.id, values: {} });
  for (const invalid of [
    { ...draft, fieldKey: 'f_2' }, { ...draft, recordId: other.id },
    { ...files, id: download.id }, { ...draft, id: download.id },
  ]) await assert.rejects(protocol.preview(invalid), CatalogError);
  const stored = app.catalog.saveRecord({ tableId: table.id, values: { f_1: [photo], f_3: [download] } });
  assert.equal((await read(draftUrl)).statusCode, 404);
  await assert.rejects(protocol.preview(draft), CatalogError);
  const saved = { ...draft, recordId: stored.id };
  const url = await protocol.preview(saved);
  await assert.rejects(protocol.preview({ ...saved, recordId: other.id }), CatalogError);
  await assert.rejects(protocol.preview({ ...saved, fieldKey: 'f_2' }), CatalogError);
  await assert.rejects(protocol.preview({ ...saved, fieldKey: 'f_3', id: download.id }), CatalogError);
  const anotherTable = app.catalog.createTable({ name: 'Другой раздел', fields: [{ type: 'files', fileKind: 'image', label: 'Фото' }] });
  await assert.rejects(protocol.preview({ ...saved, tableId: anotherTable.id }), CatalogError);
  app.catalog.updateTable({ id: table.id, name: table.name, fields: table.fields.map(field =>
    field.key === 'f_1' ? { ...field, fileKind: 'any' } : field) });
  assert.equal((await read(url)).statusCode, 404);
  await assert.rejects(protocol.preview(saved), CatalogError);
  await app.attachments.download(photo.id, join(root, 'копия.png'));
  assert.deepEqual(readFileSync(join(root, 'копия.png')), readFileSync(path));
});

test('ссылка просмотра ограничена окном, текущим фото и базой, формат определяется по содержимому', async t => {
  const { root } = fixture(t);
  let window = { isDestroyed: () => false };
  const path = join(root, 'upload.blob');
  let bytes;
  const services = {
    info: { databasePath: 'A.sqlite' },
    databaseRevision: 0,
    attachments: { prepareStorage: async () => {}, photoSource: () => ({ path, size: bytes.length }) },
  };
  const protocol = createPhotoProtocol(services, () => window);
  const get = (url, method = 'GET') => protocol.respond({ url, method });
  bytes = Buffer.from('GIF89a');
  writeFileSync(path, bytes);
  const original = await protocol.preview({});
  const pending = get(original);
  const active = await protocol.preview({});
  assert.equal((await pending).statusCode, 404);
  assert.equal((await get(original)).statusCode, 404);
  assert.equal((await get(active, 'POST')).statusCode, 404);
  assert.equal((await get(active + '?other')).statusCode, 404);
  for (const [content, mime] of [
    ['GIF89a', 'image/gif'], [Buffer.from('ffd8ffe1', 'hex'), 'image/jpeg'],
    ['RIFF0000WEBP', 'image/webp'], ['<?xml version="1.0"?><!-- photo --><svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml'],
    [Buffer.from('\ufeff<?xml version="1.0" encoding="UTF-16"?><svg/>', 'utf16le'), 'image/svg+xml'],
    [Buffer.from('00000018667479706d6966310000000061766966', 'hex'), 'image/avif'],
  ]) {
    bytes = Buffer.from(content);
    writeFileSync(path, bytes);
    const result = await get(active);
    assert.equal(result.statusCode, 200);
    assert.equal(result.headers['Content-Type'], mime);
    assert.equal(result.headers['X-Content-Type-Options'], 'nosniff');
    assert.match(result.headers['Content-Security-Policy'], /default-src 'none'/);
    const chunks = [];
    for await (const chunk of result.data) chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks), bytes);
  }
  for (const invalid of ['<html><svg/></html>', 'MZ', '<!-- unfinished <svg/>']) {
    bytes = Buffer.from(invalid);
    writeFileSync(path, bytes);
    assert.equal((await get(active)).statusCode, 415);
  }
  services.info.databasePath = 'B.sqlite';
  services.databaseRevision++;
  assert.equal((await get(active)).statusCode, 404);
  services.info.databasePath = 'A.sqlite';
  services.databaseRevision++;
  assert.equal((await get(active)).statusCode, 404);
  const reopened = await protocol.preview({});
  window = { isDestroyed: () => false };
  assert.equal((await get(reopened)).statusCode, 404);
});

test('несколько одноимённых файлов сохраняются, скачиваются и удаляются независимо', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const sources = [join(folder('А'), 'Фото.PNG'), join(folder('Б'), 'Фото.PNG')];
  const contents = [Buffer.from([0,1,0,128]), Buffer.from([255,29])];
  sources.forEach((file, i) => writeFileSync(file, contents[i]));
  const selected = await app.attachments.stage(owner, sources);
  const directory = await app.attachments.location();
  assert.equal(directory.custom, false);
  assert.equal(dirname(dirname(directory.folder)), dirname(app.info.databasePath));
  assert.deepEqual(selected.map(f => [f.name, f.size]), [['Фото.PNG', 4], ['Фото.PNG', 2]]);
  const record = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: selected } });
  assert.deepEqual(record.values.f_1, selected);
  app.attachments.discard(selected.map(f => f.id)); // A late cancel cannot remove a committed file.
  app.close();
  const next = start();
  const target = join(root, 'скачано.png');
  for (const [i, file] of selected.entries()) {
    await next.attachments.download(file.id, target);
    assert.deepEqual(readFileSync(target), contents[i]);
  }
  const neighbour = join(directory.folder, 'Мои заметки.txt');
  writeFileSync(neighbour, 'Не трогать');
  for (const path of [next.info.databasePath, next.info.databasePath + '-wal', neighbour, join(root, 'profile', 'database-location.json')]) {
    await assert.rejects(next.attachments.download(selected[0].id, path), CatalogError);
  }
  next.catalog.saveRecord({ tableId: owner.tableId, id: record.id, values: { f_1: [selected[1].id] } });
  assert.equal(existsSync(join(directory.folder, selected[0].id + '.blob')), false);
  next.catalog.deleteRecord({ tableId: owner.tableId, id: record.id });
  assert.equal(existsSync(join(directory.folder, selected[1].id + '.blob')), false);
  assert.throws(() => next.attachments.describe(selected[1].id), CatalogError);
  assert.equal(readFileSync(neighbour, 'utf8'), 'Не трогать');
});

test('отмена, частичная ошибка выбора и неудачная запись не меняют сохранённые вложения', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const owner = setup(app);
  const file = join(root, 'вид.png');
  const invalid = join(root, 'текст.txt');
  writeFileSync(file, 'one');
  writeFileSync(invalid, 'two');
  await assert.rejects(app.attachments.stage(owner, [file, invalid]), CatalogError);
  const { folder } = await app.attachments.location();
  assert.deepEqual(readdirSync(folder), ['.inventory-storage.json']);
  const [item] = await app.attachments.stage(owner, [file]);
  assert.throws(() => app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [item], extra: 'ошибка' } }), CatalogError);
  assert.deepEqual(app.attachments.describe(item.id), item);
  app.attachments.discard([item.id]);
  assert.deepEqual(readdirSync(folder), ['.inventory-storage.json']);
  await app.attachments.stage(owner, [file]);
  app.close();
  assert.deepEqual(readdirSync(folder), ['.inventory-storage.json']);
});

test('выбор папки, возврат к стандартной и перенос базы сохраняют вложения обеих копий', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const source = join(root, 'фото.png');
  writeFileSync(source, 'содержимое');
  const [first] = await app.attachments.stage(owner, [source]);
  const { id } = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [first] } });
  const [second] = await app.attachments.stage({ ...owner, recordId: id }, [source]);
  const custom = folder('Общая папка');
  writeFileSync(join(custom, 'свой файл'), 'пользователь');
  const moved = await app.attachments.setFolder(custom);
  assert.equal(dirname(moved.folder), custom);
  assert.equal(moved.custom, true);
  app.catalog.saveRecord({ id, tableId: owner.tableId, values: { f_1: [first, second] } });
  const previous = app.info.databasePath;
  const movedDb = (await app.relocateDatabase(folder('Другой диск'))).databasePath;
  const fork = await app.attachments.location();
  assert.equal(dirname(fork.folder), custom);
  assert.notEqual(moved.folder, fork.folder);
  app.catalog.deleteTable({ id: owner.tableId });
  await app.openDatabase(previous);
  for (const file of [first, second]) {
    await app.attachments.download(file.id, join(root, 'скачано'));
    assert.equal(readFileSync(join(root, 'скачано'), 'utf8'), 'содержимое');
  }
  const reset = await app.attachments.setFolder(null);
  assert.equal(reset.custom, false);
  const defaultCopy = (await app.relocateDatabase(folder('Локальная база'))).databasePath;
  assert.equal(dirname(dirname((await app.attachments.location()).folder)), dirname(defaultCopy));
  await app.attachments.download(first.id, join(root, 'копия'));
  assert.equal(readFileSync(join(root, 'копия'), 'utf8'), 'содержимое');
  await app.openDatabase(movedDb);
  assert.throws(() => app.attachments.describe(first.id), CatalogError);
  assert.equal(readFileSync(join(custom, 'свой файл'), 'utf8'), 'пользователь');
});

test('ручная копия базы получает собственную папку и не удаляет оригинальные файлы', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const upload = join(root, 'файл.gif');
  writeFileSync(upload, 'GIF');
  const [file] = await app.attachments.stage(owner, [upload]);
  const record = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [file] } });
  const original = app.info.databasePath;
  const originalStore = await app.attachments.location();
  app.close();
  const copy = join(folder('Копия'), 'inventory-copy.sqlite');
  copyFileSync(original, copy);
  const next = start();
  await next.openDatabase(copy);
  assert.notEqual((await next.attachments.location()).folder, originalStore.folder);
  next.catalog.deleteRecord({ tableId: owner.tableId, id: record.id });
  await next.openDatabase(original);
  const result = join(root, 'сохранено.gif');
  await next.attachments.download(file.id, result);
  assert.equal(readFileSync(result, 'utf8'), 'GIF');
});

test('изменение ручной копии во время асинхронного переноса файлов отменяет переключение', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const image = join(root, 'снимок.png');
  writeFileSync(image, 'исходное фото');
  const files = await app.attachments.stage(owner, [image]);
  app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: files } });
  const original = app.info.databasePath;
  app.close();
  const directory = folder('Копия');
  const copy = join(directory, 'архив.sqlite');
  copyFileSync(original, copy);
  const next = start();
  const copyFile = fsPromises.copyFile;
  const transfer = t.mock.method(fsPromises, 'copyFile', async (...args) => {
    const writer = new DatabaseSync(copy);
    try { writer.exec('DELETE FROM catalog_attachments'); }
    finally { writer.close(); }
    return copyFile(...args);
  });
  try {
    syncBuiltinESMExports();
    const opening = next.openDatabase(copy);
    assert.equal(next.info.databasePath, original);
    await assert.rejects(next.attachments.stage(owner, [image]), CatalogError);
    await assert.rejects(opening, /Вложения изменились/);
  } finally {
    transfer.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(next.info.databasePath, original);
  assert.equal(next.databaseRevision, 0);
  assert.deepEqual(readdirSync(directory), [basename(copy)]);
  assert.deepEqual(next.attachments.describe(files[0].id), files[0]);
});

test('после подмены базы при выключенной программе параллельные чтения создают одну независимую папку', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const image = join(root, 'фото.png');
  writeFileSync(image, 'изображение');
  const files = await app.attachments.stage(owner, [image]);
  app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: files } });
  const source = app.info.databasePath;
  const previous = await app.attachments.location();
  const directory = folder('Новая база');
  const target = join(directory, 'база.sqlite');
  await app.createDatabase(target);
  app.close();
  copyFileSync(source, target);
  const next = start();
  const output = join(root, 'выгружено.png');
  const [first, second] = await Promise.all([
    next.attachments.location(), next.attachments.location(), next.attachments.download(files[0].id, output),
  ]);
  assert.deepEqual(first, second);
  assert.notEqual(first.folder, previous.folder);
  assert.deepEqual(readdirSync(join(directory, 'inventory-files')), [basename(first.folder)]);
  assert.equal(readFileSync(output, 'utf8'), 'изображение');
  assert.ok(existsSync(join(previous.folder, files[0].id + '.blob')));
});

test('восстанавливает вложения на новом компьютере из соседней папки или выбранной копии', async t => {
  const { root, start, folder } = fixture(t);
  const original = start();
  const owner = setup(original);
  const custom = folder('Старый архив');
  const previous = await original.attachments.setFolder(custom);
  const file = join(root, 'скриншот.png');
  writeFileSync(file, 'image');
  const [item] = await original.attachments.stage(owner, [file]);
  original.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [item] } });
  const database = original.info.databasePath;
  original.close();
  const backup = folder('Новый компьютер');
  const localBackup = folder('База с соседней папкой');
  copyFileSync(database, join(backup, 'база.db'));
  copyFileSync(database, join(localBackup, 'база.db'));
  copyStorage(previous.folder, join(localBackup, 'inventory-files'));
  renameSync(custom, custom + '-копия');
  renameSync(database, database + '-offline');
  const restored = start();
  const recovered = join(root, 'результат.png');
  await restored.openDatabase(join(backup, 'база.db'));
  assert.equal(restored.catalog.listTables().length, 1);
  assert.equal((await restored.attachments.location()).custom, true);
  await assert.rejects(restored.attachments.download(item.id, recovered), CatalogError);
  // The user can choose the copied private folder itself as well as its parent.
  await restored.attachments.setFolder(join(custom + '-копия', basename(previous.folder)));
  await restored.attachments.download(item.id, recovered);
  assert.equal(readFileSync(recovered, 'utf8'), 'image');
  await restored.openDatabase(join(localBackup, 'база.db'));
  assert.equal((await restored.attachments.location()).custom, false);
  await restored.attachments.download(item.id, recovered);
  assert.equal(readFileSync(recovered, 'utf8'), 'image');
});

test('целая резервная копия восстанавливает повреждённую папку, сохраняя новые черновики', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const file = join(root, 'фото.png');
  writeFileSync(file, 'сохранено');
  const [photo] = await app.attachments.stage(owner, [file]);
  const row = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [photo] } });
  const current = await app.attachments.location();
  const backup = copyStorage(current.folder, folder('Резервная копия'));
  const upload = join(root, 'новый.png');
  writeFileSync(upload, 'черновик');
  const [draft] = await app.attachments.stage({ ...owner, recordId: row.id }, [upload]);
  const draftPath = join(current.folder, draft.id + '.blob');
  rmSync(join(current.folder, photo.id + '.blob'));

  const marker = join(backup, '.inventory-storage.json');
  const original = readFileSync(marker, 'utf8');
  writeFileSync(marker, JSON.stringify({ ...JSON.parse(original), databasePath: join(root, 'другая.sqlite') }));
  await assert.rejects(app.attachments.setFolder(backup), CatalogError);
  assert.deepEqual(await app.attachments.location(), current);
  assert.ok(existsSync(draftPath));
  writeFileSync(marker, original);

  renameSync(draftPath, draftPath + '.offline');
  await assert.rejects(app.attachments.setFolder(dirname(backup)), /новый\.png/);
  assert.deepEqual(readdirSync(dirname(backup)), [basename(backup)]);
  assert.deepEqual(await app.attachments.location(), current);
  renameSync(draftPath + '.offline', draftPath);

  const next = await app.attachments.setFolder(backup);
  assert.notEqual(next.folder, backup);
  assert.notEqual(next.folder, current.folder);
  assert.ok(existsSync(join(backup, photo.id + '.blob')));
  assert.ok(!existsSync(draftPath));
  app.catalog.saveRecord({ tableId: owner.tableId, id: row.id, values: { f_1: [photo, draft] } });
  for (const [item, expected] of [[photo, 'сохранено'], [draft, 'черновик']]) {
    const target = join(root, 'восстановлено.png');
    await app.attachments.download(item.id, target);
    assert.equal(readFileSync(target, 'utf8'), expected);
  }
});

test('копию базы можно открыть для восстановления, когда у оригинала пропал один файл', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const file = join(root, 'вид.png');
  writeFileSync(file, 'оригинал');
  const [photo] = await app.attachments.stage(owner, [file]);
  app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [photo] } });
  const current = (await app.attachments.location()).folder;
  const backup = copyStorage(current, folder('Отдельный архив'));
  const copy = join(folder('Копия базы'), 'база.db');
  const database = app.info.databasePath;
  app.close();
  copyFileSync(database, copy);
  rmSync(join(current, photo.id + '.blob'));

  const next = start();
  await next.openDatabase(copy);
  await next.attachments.setFolder(dirname(backup));
  const target = join(root, 'результат.png');
  await next.attachments.download(photo.id, target);
  assert.equal(readFileSync(target, 'utf8'), 'оригинал');
});

test('сбой копирования оставляет прежнее хранилище и файлы пользователя на месте', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const file = join(root, 'фото.png');
  writeFileSync(file, 'image');
  const [first, second] = await app.attachments.stage(owner, [file, file]);
  app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [first, second] } });
  const source = await app.attachments.location();
  const missing = join(source.folder, second.id + '.blob');
  renameSync(missing, missing + '.backup');
  const destination = folder('Новая папка');
  writeFileSync(join(destination, 'чужой файл'), 'данные');
  await assert.rejects(app.attachments.setFolder(destination), CatalogError);
  assert.deepEqual(await app.attachments.location(), source);
  assert.deepEqual(readdirSync(destination), ['чужой файл']);
  renameSync(missing + '.backup', missing);
  await app.attachments.setFolder(destination);
  assert.notEqual((await app.attachments.location()).folder, source.folder);
});

test('отключённый диск можно сменить после удаления последнего файла, очистка повторяется при подключении', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const removable = folder('Съёмный диск');
  const previous = await app.attachments.setFolder(removable);
  const image = join(root, 'вид.png');
  writeFileSync(image, 'image');
  const [file] = await app.attachments.stage(owner, [image]);
  const record = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [file] } });
  renameSync(removable, removable + '-offline');
  app.catalog.deleteRecord({ tableId: owner.tableId, id: record.id });
  await app.attachments.setFolder(null);
  assert.deepEqual(app.catalog.listRemovedAttachmentIds(), [file.id]);
  assert.equal(existsSync(removable), false);
  const [newFile] = await app.attachments.stage(owner, [image]);
  const another = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [newFile] } });
  app.catalog.deleteRecord({ tableId: owner.tableId, id: another.id });
  assert.deepEqual(app.catalog.listRemovedAttachmentIds(), [file.id]);
  assert.equal(existsSync(join((await app.attachments.location()).folder, newFile.id + '.blob')), false);
  renameSync(removable + '-offline', removable);
  assert.ok(existsSync(join(previous.folder, file.id + '.blob')));
  await app.attachments.location();
  await app.attachments.location();
  assert.deepEqual(app.catalog.listRemovedAttachmentIds(), []);
  assert.equal(existsSync(join(previous.folder, file.id + '.blob')), false);
});

test('очистка подтверждает одной пачкой успешные удаления и повторяет только неудачные', async t => {
  const { root, start } = fixture(t);
  const app = start();
  const owner = setup(app);
  const file = join(root, 'фото.png');
  writeFileSync(file, 'данные');
  const files = await app.attachments.stage(owner, [file, file, file]);
  const row = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: files } });
  const [first, locked, last] = files;
  const path = join((await app.attachments.location()).folder, locked.id + '.blob');
  const acknowledge = t.mock.method(app.attachments.catalog, 'forgetRemovedAttachments');
  const warning = t.mock.method(console, 'warn', () => {});
  const unlink = fs.unlinkSync;
  const lock = t.mock.method(fs, 'unlinkSync', file => {
    if (file === path) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    return unlink(file);
  });
  try {
    syncBuiltinESMExports();
    app.catalog.deleteRecord({ tableId: owner.tableId, id: row.id });
  } finally {
    lock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(app.catalog.listRemovedAttachmentIds(), [locked.id]);
  assert.equal(warning.mock.callCount(), 1);
  assert.ok(existsSync(path));
  assert.equal(acknowledge.mock.callCount(), 1);
  assert.deepEqual(new Set(acknowledge.mock.calls[0].arguments[0]), new Set([first.id, last.id]));
  await app.attachments.location();
  assert.equal(acknowledge.mock.callCount(), 2);
  assert.deepEqual(acknowledge.mock.calls[1].arguments[0], [locked.id]);
  assert.deepEqual(app.catalog.listRemovedAttachmentIds(), []);
  assert.ok(!existsSync(path));
});

test('чтение папки вложений не изменяет новую базу во время переноса', async t => {
  const { start, folder } = fixture(t);
  const app = start();
  const destination = folder('Копия');
  const before = app.attachments.location();
  const transfer = app.relocateDatabase(destination);
  const during = app.attachments.location();
  await Promise.all([assert.rejects(before, /перенос/), assert.rejects(during, /перенос/), transfer]);
  assert.equal(app.info.databasePath, join(destination, 'inventory.sqlite'));
  assert.equal((await app.attachments.location()).custom, false);
});

test('отложенное чтение папки не открывает базу после закрытия приложения', async t => {
  const { start } = fixture(t);
  const app = start();
  const reading = app.attachments.location();
  app.close();
  await assert.rejects(reading, /закрыто/);
  assert.throws(() => app.settings.getTheme(), /закрыто/);
  const db = new DatabaseSync(app.info.databasePath, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT value FROM app_settings WHERE key = 'attachmentStorage'").get(), undefined);
  } finally { db.close(); }
});

test('перенос базы копирует файлы до переключения и отменяется при изменении вложений', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const path = join(root, 'скан.png');
  writeFileSync(path, 'image');
  const files = await app.attachments.stage(owner, [path]);
  const record = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: files } });
  const source = app.info.databasePath;
  const destination = folder('Копия');
  const transfer = app.relocateDatabase(destination);
  assert.equal(app.info.databasePath, source);
  await assert.rejects(app.createDatabase(join(root, 'other.sqlite')), CatalogError);
  await assert.rejects(app.attachments.stage(owner, [path]), CatalogError);
  app.catalog.deleteRecord(record);
  await assert.rejects(transfer, CatalogError);
  assert.equal(app.info.databasePath, source);
  assert.equal(app.databaseRevision, 0);
  assert.deepEqual(readdirSync(destination), []);
  await app.relocateDatabase(destination);
  assert.equal(app.databaseRevision, 1);
});

test('перенос обрабатывает изменение вложений во время фонового копирования', async t => {
  const { root, start, folder } = fixture(t);
  const app = start();
  const owner = setup(app);
  const image = join(root, 'кадр.png');
  writeFileSync(image, 'image');
  const [file] = await app.attachments.stage(owner, [image]);
  const record = app.catalog.saveRecord({ tableId: owner.tableId, values: { f_1: [file] } });
  const previous = await app.attachments.location();
  const destination = folder('Другая папка');
  const change = app.attachments.setFolder(destination);
  app.catalog.deleteRecord({ tableId: owner.tableId, id: record.id });
  await assert.rejects(change, CatalogError);
  assert.deepEqual(await app.attachments.location(), previous);
  assert.deepEqual(readdirSync(destination), []);
  await app.attachments.setFolder(destination);
  assert.equal(dirname((await app.attachments.location()).folder), destination);
});
