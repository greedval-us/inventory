import test from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../../src/main/database/Database.js';
import { createCatalog } from '../../src/main/catalog/createCatalog.js';
import { sortedPage } from '../../src/main/catalog/sortedPage.js';

function fixture(t) {
  const database = new Database(':memory:');
  t.after(() => database.close());
  return { db: database.open(), catalog: createCatalog(database) };
}

test('короткая страница текста не требует полной сортировки всех совпадений', t => {
  const { db, catalog } = fixture(t);
  const table = catalog.createTable({ name: 'Каталог', fields: [{ label: 'Название', type: 'text' }] });
  const count = 8192;
  db.exec(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < ${count})
    INSERT INTO catalog_records(table_id, search_values) SELECT ${table.id}, '{}' FROM seq;
    INSERT INTO inventory_${table.id}(id, f_1) SELECT id, 'Товар ' || ((id * 7919) % ${count}) FROM catalog_records;`);

  // Count real collation work instead of depending on machine speed or garbage collection.
  const compare = Object.getOwnPropertyDescriptor(Intl.Collator.prototype, 'compare').get;
  let comparisons = 0;
  t.mock.getter(Intl.Collator.prototype, 'compare', function () {
    const collate = compare.call(this);
    return (a, b) => { comparisons++; return collate(a, b); };
  });
  for (const direction of ['asc', 'desc']) {
    for (const offset of [0, 50, count - 100, count - 50]) {
      comparisons = 0;
      const page = catalog.searchRecords({ tableId: table.id, sort: { key: 'f_1', direction }, offset, limit: 50 });
      assert.equal(page.total, count);
      assert.deepEqual(page.rows.map(row => row.values.f_1), Array.from({ length: 50 }, (_, i) =>
        'Товар ' + (direction === 'asc' ? offset + i : count - 1 - offset - i)));
      assert.ok(comparisons < count * 4, `Page required ${comparisons} text comparisons for ${count} records`);
    }
  }
});

test('средние страницы не увеличивают число сравнений относительно полной сортировки', () => {
  const count = 8192;
  const values = Array.from({ length: count }, (_, i) => 'Товар ' + (((i + 1) * 7919) % count));
  const alphabet = new Intl.Collator('ru', { sensitivity: 'accent', numeric: true });
  let comparisons = 0;
  const compare = (a, b) => { comparisons++; return alphabet.compare(a, b); };
  const ordered = [...values].sort(compare);
  const fullSortComparisons = comparisons;
  for (const offset of [Math.floor(count / 3), count / 2, Math.floor(count * 2 / 3)]) {
    comparisons = 0;
    const page = sortedPage(values.values(), compare, { offset, limit: 50, total: count });
    assert.deepEqual(page, ordered.slice(offset, offset + 50));
    assert.ok(comparisons <= fullSortComparisons,
      `Page required ${comparisons} text comparisons; full sort required ${fullSortComparisons}`);
  }
});

test('страницы текстовой сортировки сохраняют русский порядок, равные ключи и пустые значения', t => {
  const { catalog } = fixture(t);
  const table = catalog.createTable({ name: 'Метки', fields: [{ label: 'Название', type: 'text' }] });
  const values = ['Якорь', ' яблоко 10 ', 'Яблоко 2', 'яблоко 2', null, 'Архив', null, 'Ёлка', 'Ель'];
  const records = values.map(value => catalog.saveRecord({ tableId: table.id, values: { f_1: value } }));
  for (const [direction, expected] of [
    ['asc', [5, 7, 8, 3, 2, 1, 0, 6, 4]],
    ['desc', [0, 1, 3, 2, 8, 7, 5, 6, 4]],
  ]) {
    const sort = { key: 'f_1', direction };
    for (const limit of [1, 2, 4, 20]) {
      for (const offset of [0, 1, 3, 7, 8, 9, 20, Number.MAX_SAFE_INTEGER]) {
        const page = catalog.searchRecords({ tableId: table.id, sort, offset, limit });
        assert.deepEqual(page.rows.map(row => row.id), expected.slice(offset, offset + limit).map(index => records[index].id));
      }
    }
    catalog.setTableSort({ tableId: table.id, sort });
    const [sheet] = catalog.exportSheets({ tableId: table.id, collectionId: null, query: '', field: '',
      sections: [{ tableId: table.id, fieldKeys: ['f_1'] }] });
    assert.deepEqual(sheet.rows.map(row => row.id), expected.map(index => records[index].id));
  }
});
