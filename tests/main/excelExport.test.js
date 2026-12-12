import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { createExcelExport } from '../../src/main/windows/excelExport.js';
import { writeWorkbook } from '../../src/main/export/workbook.js';

const sheet = { name: 'Акты', fields: [{ key: 'f_1', label: 'Номер', type: 'text' }], rows: [] };

function fixture(showSaveDialog, sheets = [sheet]) {
  const parent = { isDestroyed: () => false };
  const services = {
    catalog: { exportSheetNames: () => sheets.map(item => item.name), withExportSheets: (_, consume) => consume(sheets) },
    info: { databasePath: null }, databaseRevision: 0,
  };
  return { parent, services, run: createExcelExport({ dialog: { showSaveDialog }, getWindow: () => parent, services }) };
}

test('отмена и закрытие окна прерывают экспорт, одновременно открывается один диалог', async () => {
  let answer;
  const { run, parent, services } = fixture(() => new Promise(resolve => { answer = resolve; }));
  services.catalog.withExportSheets = () => assert.fail('Не загружать строки до подтверждения пути');
  const first = run({});
  await assert.rejects(run({}), /завершения/);
  answer({ canceled: true });
  assert.equal(await first, null);
  const second = run({});
  parent.isDestroyed = () => true;
  answer({ canceled: false, filePath: 'не создавать.xlsx' });
  assert.equal(await second, null);
  await assert.rejects(fixture(() => assert.fail('Не нужно выбирать файл без совпадений'), []).run({}), /нет записей/);
});

test('смена базы во время диалога отменяет выгрузку до загрузки строк', async () => {
  const { run, services } = fixture(async () => {
    services.databaseRevision++;
    return { canceled: false, filePath: 'не создавать.xlsx' };
  });
  services.catalog.withExportSheets = () => assert.fail('Нельзя читать записи другой базы');
  assert.equal(await run({}), null);
});

test('экспорт читает однопроходные строки порциями, сохраняет порядок, ширину и общее число записей', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'inventory-stream-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const filePath = join(folder, 'Список.xlsx');
  function* rows() {
    for (let i = 0; i < 615; i++) {
      const value = i === 98 ? 'а'.repeat(20) : i === 100 ? 'б'.repeat(40) : String(i);
      yield { values: { f_1: value } };
    }
  }
  const { run } = fixture(async () => ({ canceled: false, filePath }), [
    { ...sheet, rows: rows() },
    { ...sheet, name: 'Пустой', rows: [][Symbol.iterator]() },
    { ...sheet, name: 'Ещё', rows: [{ values: {} }] },
  ]);
  assert.deepEqual(await run({}), { filePath, sheetCount: 3, rowCount: 616 });
  const workbook = await new ExcelJS.Workbook().xlsx.readFile(filePath);
  const [first, empty, last] = workbook.worksheets;
  assert.equal(first.autoFilter, 'A1:A616');
  assert.equal(first.getColumn(1).width, 22);
  assert.equal(first.getCell('A102').value, 'б'.repeat(40));
  assert.equal(first.getCell('A616').value, '614');
  assert.equal(empty.rowCount, 1);
  assert.equal(last.rowCount, 2);
});

test('смена базы между порциями прерывает чтение и оставляет предыдущую книгу на месте', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'inventory-excel-cancel-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const filePath = join(folder, 'Акты.xlsx');
  await writeFile(filePath, 'оригинал');
  let read = 0;
  let closed = false;
  function* rows() {
    try {
      setImmediate(() => { services.databaseRevision++; });
      for (; read < 1000; read++) yield { values: { f_1: String(read) } };
    } finally {
      closed = true;
    }
  }
  const { run, services } = fixture(async () => ({ canceled: false, filePath }), [{ ...sheet, rows: rows() }]);
  assert.equal(await run({}), null);
  assert.equal(closed, true);
  assert.ok(read > 0 && read < 1000);
  assert.equal(await readFile(filePath, 'utf8'), 'оригинал');
  assert.deepEqual(await readdir(folder), ['Акты.xlsx']);
});

test('ошибка открытия выходного потока прерывает чтение до конца списка', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'inventory-excel-io-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  let closed = false;
  function* rows() {
    try {
      for (let i = 0; i < 10000; i++) yield { values: { f_1: String(i) } };
      assert.fail('При ошибке диска не нужно читать все записи');
    } finally {
      closed = true;
    }
  }
  const file = join(folder, 'нет папки', 'Тест.xlsx');
  await assert.rejects(writeWorkbook([{ ...sheet, rows: rows() }], file), { code: 'ENOENT' });
  assert.equal(closed, true);
});

test('ошибка выгрузки сохраняет прежний файл, очищает временный и позволяет повторить сохранение', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'inventory-excel-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const filePath = join(folder, 'Акты.xlsx');
  const previous = Buffer.from('предыдущая версия');
  await writeFile(filePath, previous);
  const sheets = [{ ...sheet, rows: [{ values: { f_1: 'a'.repeat(32768) } }] }];
  const { run, services } = fixture(async () => ({ canceled: false, filePath }), sheets);
  await assert.rejects(run({}));
  assert.deepEqual(await readFile(filePath), previous);
  assert.deepEqual(await readdir(folder), ['Акты.xlsx']);
  services.info.databasePath = filePath;
  await assert.rejects(run({}), /база данных/);
  assert.deepEqual(await readFile(filePath), previous);
  services.info.databasePath = null;
  sheets[0] = sheet;
  assert.deepEqual(await run({}), { filePath, sheetCount: 1, rowCount: 0 });
  assert.equal((await readFile(filePath)).subarray(0, 2).toString(), 'PK');
  assert.deepEqual(await readdir(folder), ['Акты.xlsx']);
});
