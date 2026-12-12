import test from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../../src/main/database/Database.js';
import { createCatalog } from '../../src/main/catalog/createCatalog.js';
import { CatalogError } from '../../src/shared/catalogError.js';
import { formatTemporalValue } from '../../src/shared/catalogFields.js';

function fixture(t) {
  const database = new Database(':memory:');
  t.after(() => database.close());
  return createCatalog(database);
}

test('числа сохраняются без молчаливого округления при создании и изменении записи', t => {
  const catalog = fixture(t);
  const { id: tableId } = catalog.createTable({ name: 'Измерения', fields: [{ label: 'Вес', type: 'number' }] });
  const save = (value, id) => catalog.saveRecord({ tableId, id, values: { f_1: value } });
  const original = save(' +0012,5000 ');
  assert.equal(original.values.f_1, 12.5);
  for (const input of ['9007199254740993', '1000000000000000100', '0,123456789012345678', '1e-500', '1e500']) {
    for (const id of [undefined, original.id]) assert.throws(() => save(input, id), /Вес.*точности.*«Текст»/);
  }
  assert.deepEqual(catalog.searchRecords().rows, [original]);
  for (const [input, expected] of [['-2,50E+2', -250], ['0.1', 0.1], ['5e-324', Number.MIN_VALUE],
    ['9007199254740992', 2 ** 53], ['0e-500', 0], [0, 0], ['', null]]) {
    save(input, original.id);
    assert.equal(catalog.searchRecords().rows[0].values.f_1, expected);
  }
});

test('копия записи сохраняет исторические значения и доступна для поиска в том же разделе', t => {
  const catalog = fixture(t);
  const table = catalog.createTable({ name: 'Приборы', fields: [
    { label: 'Код', type: 'text' }, { label: 'Комментарий', type: 'text' },
    { label: 'Остаток', type: 'number' }, { label: 'Проверен', type: 'checkbox' },
  ] });
  const values = { f_1: 'ТК\0-324', f_2: null, f_3: 0, f_4: false };
  const source = catalog.saveRecord({ tableId: table.id, values });
  catalog.updateTable({ id: table.id, fields: table.fields.map(field => ({ ...field, required: true })) });
  const another = catalog.createTable({ name: 'Другое', fields: table.fields });

  assert.throws(() => catalog.copyRecord({ tableId: another.id, id: source.id }), /Запись не найдена/);
  assert.throws(() => catalog.copyRecord({ tableId: table.id, id: 0 }), CatalogError);
  const copy = catalog.copyRecord({ tableId: table.id, id: source.id });
  assert.notEqual(copy.id, source.id);
  assert.equal(copy.tableId, table.id);
  assert.deepEqual(catalog.searchRecords({ tableId: table.id, query: '324' }).rows.map(row => row.values), [values, values]);
  catalog.deleteRecord({ tableId: table.id, id: source.id });
  assert.deepEqual(catalog.searchRecords().rows, [{ ...source, id: copy.id }]);
});

test('цвет строки сохраняется как шестизначный HEX, очищается и проверяется перед записью', t => {
  const catalog = fixture(t);
  const table = catalog.createTable({ name: 'Цвета', fields: [
    { label: 'Метка', type: 'color' }, { label: 'Резерв', type: 'color' },
  ] });
  const row = catalog.saveRecord({ tableId: table.id, values: { f_1: ' #Ab12EF ' } });
  assert.deepEqual(row.values, { f_1: '#ab12ef', f_2: null });
  assert.deepEqual(catalog.searchRecords({ field: 'Метка', query: '#AB12EF' }).rows, [row]);
  const update = value => catalog.saveRecord({ id: row.id, tableId: table.id, values: { f_1: value } });
  for (const value of ['#abc', 'ab12ef', '#11223344', '#gg0000', 'red', 123456]) {
    assert.throws(() => update(value), /Метка/);
  }
  assert.deepEqual(catalog.searchRecords().rows, [row]);
  assert.equal(update('').values.f_1, null);
  catalog.updateTable({ id: table.id, fields: [{ ...table.fields[0], required: true }, table.fields[1]] });
  assert.throws(() => update(null), /обязательное поле «Метка»/);
  assert.equal(update('#000000').values.f_1, '#000000');
});

test('обязательные поля проверяются при сохранении, включая старые строки; 0 и Нет сохраняются', t => {
  const catalog = fixture(t);
  const table = catalog.createTable({ name: 'Приборы', fields: [
    { label: 'Код', type: 'text' }, { label: 'Количество', type: 'number' },
    { label: 'Проверен', type: 'checkbox' }, { label: 'Тип', type: 'select', options: ['Новый'] },
  ] });
  const prior = catalog.saveRecord({ tableId: table.id, values: { f_1: 'TK-245', f_2: 0, f_4: 'Новый' } });
  catalog.updateTable({ id: table.id, fields: table.fields.map(field => ({ ...field, required: true })) });
  assert.deepEqual(catalog.searchRecords({ tableId: table.id }).rows, [prior]);
  const update = values => catalog.saveRecord({ tableId: table.id, id: prior.id, values });
  assert.throws(() => update({ f_1: 'Другое' }), /Проверен/);
  assert.deepEqual(catalog.searchRecords({ tableId: table.id }).rows, [prior]);
  const complete = update({ f_3: false });
  assert.deepEqual(complete.values, { f_1: 'TK-245', f_2: 0, f_3: false, f_4: 'Новый' });
  for (const [key, invalid] of Object.entries({ f_1: '  ', f_2: '', f_3: null, f_4: ' ' })) {
    assert.throws(() => update({ [key]: invalid }), CatalogError);
  }
  assert.throws(() => catalog.saveRecord({ tableId: table.id, values: { f_1: 'TK' } }), /Количество/);
  assert.deepEqual(catalog.searchRecords({ tableId: table.id }).rows, [complete]);
});

test('год и месяц, местная дата и время сохраняются и ищутся в русском и ISO-формате', t => {
  const catalog = fixture(t);
  const table = catalog.createTable({ name: 'Обслуживание', fields: [
    { label: 'Период', type: 'month', required: true },
    { label: 'Приём', type: 'datetime', required: true },
    { label: 'Срок', type: 'date', required: true },
  ] });
  const save = values => catalog.saveRecord({ tableId: table.id, values });
  const row = save({ f_1: '02.2024', f_2: '29.02.2024 23:51', f_3: '29.02.2024' });
  assert.deepEqual(row.values, { f_1: '2024-02', f_2: '2024-02-29T23:51', f_3: '2024-02-29' });
  assert.equal(formatTemporalValue('month', row.values.f_1), '02.2024');
  assert.equal(formatTemporalValue('datetime', row.values.f_2), '29.02.2024 23:51');
  assert.equal(formatTemporalValue('date', row.values.f_3), '29.02.2024');
  for (const [field, query] of [
    ['Период', '02.2024'], ['Период', '2024-02'],
    ['Приём', '29.02.2024 23:51'], ['Приём', '2024-02-29T23:51'], ['Срок', '29.02'],
  ]) {
    assert.deepEqual(catalog.searchRecords({ field, query }).rows, [row]);
  }
  for (const [key, values] of Object.entries({
    f_1: [null, '2026-13', '2024-00', '22.11.2024'],
    f_2: [null, '2023-02-29T12:30', '2024-02-29T24:15', '2024-02-29T23:60', '2024-02-29T00:10Z'],
    f_3: [null, '31.04.2026'],
  })) {
    for (const invalid of values) assert.throws(() => save({ ...row.values, [key]: invalid }), CatalogError);
  }
  assert.deepEqual(catalog.searchRecords({ tableId: table.id }).rows, [row]);
});
