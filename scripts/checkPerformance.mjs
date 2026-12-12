import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Database } from '../src/main/database/Database.js';
import { createCatalog } from '../src/main/catalog/createCatalog.js';

const rowCount = Number(process.argv[2] ?? 50_000);
if (!Number.isSafeInteger(rowCount) || rowCount < 100 || rowCount > 1_000_000) {
  throw new Error('Usage: node --expose-gc scripts/checkPerformance.mjs [100..1000000]');
}
if (!global.gc) throw new Error('Run with --expose-gc to measure retained heap.');

const temporaryRoot = resolve(tmpdir());
const directory = mkdtempSync(join(temporaryRoot, 'inventory-performance-'));
const database = new Database(join(directory, 'inventory.sqlite'));
const catalog = createCatalog(database);
const mib = bytes => Math.round(bytes / 1024 / 1024 * 100) / 100;
const round = value => Math.round(value * 100) / 100;

function measureListImport() {
  const options = Array.from({ length: 1000 }, (_, i) => 'Вариант ' + i);
  const table = catalog.createTable({ name: 'Справочник', fields: [{ label: 'Модель', type: 'select', options }] });
  const batchSize = 1000;
  const times = { first: [], last: [] };
  for (let pass = 0; pass < 4; pass++) {
    for (const position of pass % 2 ? ['last', 'first'] : ['first', 'last']) {
      const value = position === 'first' ? options[0] : options.at(-1);
      const rows = Array.from({ length: batchSize }, () => ({ f_1: value }));
      const start = performance.now();
      const result = catalog.importRecords({ tableId: table.id, fields: table.fields, rows });
      times[position].push(round(performance.now() - start));
      assert.equal(result.added, batchSize);
      assert.equal(catalog.searchRecords({ tableId: table.id, limit: 1 }).rows[0].values.f_1, value);
    }
  }
  return { batchSize, optionCount: options.length, firstMs: times.first, lastMs: times.last };
}

try {
  const table = catalog.createTable({ name: 'Нагрузочная проверка', fields: [
    { label: 'Название', type: 'text' }, { label: 'Номер', type: 'number' },
    { label: 'Примечание', type: 'text' }, { label: 'Дата', type: 'date' },
    { label: 'В наличии', type: 'checkbox' },
  ] });
  const seedStart = performance.now();
  for (let start = 0; start < rowCount; start += 1000) {
    const rows = Array.from({ length: Math.min(1000, rowCount - start) }, (_, index) => {
      const id = start + index;
      return {
        f_1: `Оборудование ${((id * 7919) % rowCount) + 1}`,
        f_2: rowCount - id,
        f_3: `Склад ${id % 17}: ${'Описание оборудования '.repeat(5)}${id % 100 === 0 ? 'контроль' : ''}`,
        f_4: '2026-11-30', f_5: id % 2 === 0,
      };
    });
    catalog.importRecords({ tableId: table.id, fields: table.fields, rows });
  }
  const seedMs = round(performance.now() - seedStart);
  const cases = [
    ['page:first', {}],
    ['page:last', { offset: rowCount - 50 }],
    ['search:substring', { query: 'контроль' }],
    ['sort:text:first', { sort: { key: 'f_1', direction: 'asc' } }],
    ['sort:text:middle', { offset: Math.floor(rowCount / 2), sort: { key: 'f_1', direction: 'asc' } }],
    ['sort:text:last', { offset: rowCount - 50, sort: { key: 'f_1', direction: 'asc' } }],
    ['sort:number:first', { sort: { key: 'f_2', direction: 'asc' } }],
    ['sort:number:last', { offset: rowCount - 50, sort: { key: 'f_2', direction: 'asc' } }],
  ];
  function query(input) {
    const page = catalog.searchRecords({ tableId: table.id, limit: 50, ...input });
    assert.equal(page.total, input.query ? Math.ceil(rowCount / 100) : rowCount);
    assert.equal(page.rows.length, Math.min(50, page.total - (input.offset ?? 0)));
    if (input.sort?.key === 'f_2') {
      assert.equal(page.rows[0].values.f_2, (input.offset ?? 0) + 1);
    }
    return page;
  }
  const measurements = [];
  for (const [name, input] of cases) {
    query(input);
    const times = [];
    const heapGrowth = [];
    for (let sample = 0; sample < 7; sample++) {
      global.gc();
      const before = process.memoryUsage().heapUsed;
      const started = performance.now();
      query(input);
      times.push(performance.now() - started);
      heapGrowth.push(Math.max(0, process.memoryUsage().heapUsed - before));
    }
    times.sort((a, b) => a - b);
    measurements.push({ name, medianMs: round(times[3]), maxMs: round(times[6]),
      maxHeapGrowthMiB: mib(Math.max(...heapGrowth)) });
  }
  // Only compare retained heap after warm-up and GC; RSS includes SQLite/V8 caches.
  global.gc();
  const retainedBefore = process.memoryUsage().heapUsed;
  for (let cycle = 0; cycle < 30; cycle++) {
    query({ sort: { key: 'f_1', direction: cycle % 2 ? 'asc' : 'desc' } });
    query({ query: 'контроль' });
  }
  global.gc();
  const retainedAfter = process.memoryUsage().heapUsed;
  console.log(JSON.stringify({ node: process.version, rowCount, seedMs, measurements, listImport: measureListImport(),
    repeatedQueries: 60, retainedBeforeMiB: mib(retainedBefore), retainedAfterMiB: mib(retainedAfter),
    retainedGrowthMiB: mib(retainedAfter - retainedBefore),
    note: 'Heap growth is sampled after each query, not a peak. Timings are diagnostic, not CI thresholds.',
  }, null, 2));
} finally {
  database.close();
  assert.equal(dirname(directory), temporaryRoot);
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
