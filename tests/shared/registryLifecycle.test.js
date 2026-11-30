import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { createPinia, disposePinia } = require('pinia');
const compiled = await build({
  entryPoints: [fileURLToPath(new URL('../../src/renderer/stores/registryStore.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue', 'pinia'],
});
const module = { exports: {} };
new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(require, module, module.exports);
const { useRegistryStore } = module.exports;

const table = { id: 1, name: 'Documents', description: '', collectionId: null, fields: [{ key: 'f_1', label: 'Name', type: 'text' }] };
const row = { id: 11, tableId: 1, values: { f_1: 'Document' } };
const groups = [{ tableId: 1, rows: [row], total: 1, offset: 0 }];
const scope = { tableId: null, collectionId: null, query: '' };

function setup(t, overrides = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const requests = [];
  globalThis.window = { inventory: {
    listTables: async () => [table],
    listCollections: async () => [],
    listTableSorts: async () => ({ 1: { key: 'f_1', direction: 'asc' } }),
    listColumnWidths: async () => ({ 1: { f_1: 180 } }),
    searchRecordGroups: async input => { requests.push(input); return groups; },
    searchRecords: async input => { requests.push(input); return { total: 1, rows: [row] }; },
    ...overrides,
  } };
  const pinia = createPinia();
  const store = useRegistryStore(pinia);
  t.after(() => {
    disposePinia(pinia);
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  });
  return { store, pinia, requests };
}

test('closing the registry cancels queued search while keeping the Pinia store and sidebar preferences', async t => {
  const { store, pinia, requests } = setup(t);
  await store.openRegistry(scope);
  const schema = store.tables;
  const widths = store.columnWidths;
  const sorts = store.sorts;
  assert.equal(store.visibleSections.length, 1);
  store.search('Document');
  store.closeRegistry();
  await delay(220);
  assert.equal(requests.length, 1);
  assert.equal(store.ready, false);
  assert.equal(store.loading, false);
  assert.deepEqual(store.visibleSections, []);
  assert.equal(useRegistryStore(pinia), store);
  assert.equal(store.tables, schema);
  assert.equal(store.columnWidths, widths);
  assert.equal(store.sorts, sorts);
  await store.openRegistry(scope);
  assert.equal(requests.length, 2);
  assert.equal(store.ready, true);
  assert.equal(store.visibleSections.length, 1);
});

for (const tableId of [null, 1]) {
  test(`closing the registry ignores pending results for tableId=${tableId}`, async t => {
    const response = Promise.withResolvers();
    const started = Promise.withResolvers();
    const load = () => { started.resolve(); return response.promise; };
    const { store } = setup(t, { searchRecords: load, searchRecordGroups: load });
    const opening = store.openRegistry({ ...scope, tableId });
    await started.promise;
    store.closeRegistry();
    response.resolve(tableId === null ? groups : { total: 1, rows: [row] });
    await opening;
    assert.equal(store.ready, false);
    assert.deepEqual(store.rows, []);
    assert.deepEqual(store.visibleSections, []);
    assert.equal(store.total, 0);
  });
}

test('closing during schema loading invalidates openRegistry before it can start loading records', async t => {
  const schema = Promise.withResolvers();
  const { store, requests } = setup(t, { listTables: () => schema.promise });
  const opening = store.openRegistry(scope);
  store.closeRegistry();
  schema.resolve([table]);
  await opening;
  assert.deepEqual(requests, []);
  assert.equal(store.ready, false);
  assert.equal(store.loading, false);
  assert.deepEqual(store.visibleSections, []);
  await store.openRegistry(scope);
  assert.equal(requests.length, 1);
  assert.equal(store.ready, true);
});

test('late refresh callbacks cannot restart record loading after the registry closes', async t => {
  const { store, requests } = setup(t);
  await store.openRegistry(scope);
  store.closeRegistry();
  await store.loadRows();
  await store.refreshAfterStructureChange();
  await store.resetSearch();
  assert.equal(requests.length, 1);
  assert.equal(store.ready, false);
  assert.equal(store.loading, false);
  assert.deepEqual(store.rows, []);
  assert.deepEqual(store.visibleSections, []);
});
