import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { effectScope, ref } from 'vue';

// Compile the production composable without creating generated files or a second Vue runtime.
const compiled = await build({
  entryPoints: [fileURLToPath(new URL('../../src/renderer/stores/useRegistryRecords.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue'],
});
const module = { exports: {} };
new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { useRegistryRecords } = module.exports;

const row = { id: 11, tableId: 1, values: { f_1: 'Document' } };
const page = { rows: [row], total: 1 };
const grouped = [{ tableId: 1, rows: [row], total: 1, offset: 0 }];

function setup(t, api, id = 1) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = { inventory: api };
  const scope = effectScope();
  const tableId = ref(id);
  const records = scope.run(() => useRegistryRecords(tableId, ref(null), ref({}), ref(true)));
  t.after(() => {
    scope.stop();
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  });
  return { records, scope, tableId };
}

test('disposing registry records cancels the queued search', async t => {
  const requests = [];
  const { records, scope } = setup(t, { searchRecords: async input => { requests.push(input); return page; } });
  records.search('Document');
  scope.stop();
  await delay(220);
  assert.deepEqual(requests, []);
  assert.deepEqual(records.rows.value, []);
});

for (const id of [null, 1]) {
  const label = id === null ? 'grouped' : 'single-section';
  test(`disposing registry records ignores a pending ${label} response`, async t => {
    const response = Promise.withResolvers();
    const { records, scope } = setup(t, {
      searchRecords: () => response.promise,
      searchRecordGroups: () => response.promise,
    }, id);
    const loading = records.loadRows();
    scope.stop();
    response.resolve(id === null ? grouped : page);
    await loading;
    assert.deepEqual(records.rows.value, []);
    assert.deepEqual(records.groups.value, []);
    assert.equal(records.total.value, 0);
    assert.equal(records.loading.value, false);
  });

  test(`disposing registry records releases loaded ${label} results`, async t => {
    const { records, scope } = setup(t, {
      searchRecords: async () => page,
      searchRecordGroups: async () => grouped,
    }, id);
    await records.loadRows();
    assert.equal(id === null ? records.groups.value.length : records.rows.value.length, 1);
    scope.stop();
    assert.deepEqual(records.rows.value, []);
    assert.deepEqual(records.groups.value, []);
    assert.equal(records.total.value, 0);
  });
}

test('changing registry scope releases the inactive result set', async t => {
  const { records, tableId } = setup(t, {
    searchRecords: async () => page,
    searchRecordGroups: async () => grouped,
  }, null);
  await records.loadRows();
  assert.deepEqual(records.groups.value, grouped);
  tableId.value = 1;
  await records.loadRows();
  assert.deepEqual(records.rows.value, [row]);
  assert.deepEqual(records.groups.value, []);
  tableId.value = null;
  await records.loadRows();
  assert.deepEqual(records.groups.value, grouped);
  assert.deepEqual(records.rows.value, []);
  assert.equal(records.total.value, 0);
});

test('refreshing a page keeps the active results until the response arrives', async t => {
  const response = Promise.withResolvers();
  let first = true;
  const { records } = setup(t, {
    searchRecords: () => {
      if (!first) return response.promise;
      first = false;
      return Promise.resolve(page);
    },
  });
  await records.loadRows();
  const loading = records.loadRows({ keepResults: true });
  assert.deepEqual(records.rows.value, [row]);
  assert.equal(records.loading.value, false);
  response.resolve({ rows: [], total: 0 });
  await loading;
  assert.deepEqual(records.rows.value, []);
});

const otherRow = { id: 22, tableId: 2, values: { f_1: 'Other' } };
const twoGroups = [
  { tableId: 1, rows: [row], total: 2, offset: 0 },
  { tableId: 2, rows: [otherRow], total: 2, offset: 0 },
];

test('paging one group requests only that group and preserves the other results', async t => {
  const requests = [];
  const updated = { tableId: 1, rows: [{ ...row, id: 12 }], total: 2, offset: 1 };
  const { records } = setup(t, { searchRecordGroups: async input => {
    requests.push(input);
    return requests.length === 1 ? twoGroups : [updated];
  } }, null);
  records.setPageSize(1);
  records.query.value = 'Document';
  await records.loadRows();
  const untouched = records.groups.value[1];
  await records.goToPage(1, 1);
  assert.deepEqual(requests[1].tableIds, [1]);
  assert.equal(requests[1].query, 'Document');
  assert.deepEqual(records.groups.value, [updated, twoGroups[1]]);
  assert.equal(records.groups.value[1], untouched);
});

test('overlapping group page changes refresh all requested offsets without losing either page', async t => {
  const pending = [];
  const requests = [];
  const { records } = setup(t, { searchRecordGroups: input => {
    requests.push(input);
    if (requests.length === 1) return Promise.resolve(twoGroups);
    const response = Promise.withResolvers();
    pending.push(response);
    return response.promise;
  } }, null);
  records.setPageSize(1);
  await records.loadRows();
  const first = records.goToPage(1, 1);
  const second = records.goToPage(2, 1);
  assert.deepEqual(requests[1].tableIds, [1]);
  assert.equal(requests[2].tableIds, undefined);
  assert.deepEqual(requests[2].offsets, { 1: 1, 2: 1 });
  const updated = twoGroups.map(group => ({ ...group, offset: 1 }));
  pending[1].resolve(updated);
  await second;
  pending[0].resolve([updated[0]]);
  await first;
  assert.deepEqual(records.groups.value, updated);
});

test('a new search prevents a late individual page from overwriting the current results', async t => {
  const pending = [];
  const { records } = setup(t, { searchRecordGroups: () => {
    if (!records.groups.value.length && !pending.length) return Promise.resolve(twoGroups);
    const response = Promise.withResolvers();
    pending.push(response);
    return response.promise;
  } }, null);
  records.setPageSize(1);
  await records.loadRows();
  const pageLoad = records.goToPage(1, 1);
  records.beginSearch('missing');
  const searchLoad = records.loadRows();
  pending[1].resolve(twoGroups.map(group => ({ ...group, offset: 0, total: 0, rows: [] })));
  await searchLoad;
  pending[0].resolve([{ ...twoGroups[0], offset: 1 }]);
  await pageLoad;
  assert.deepEqual(records.groups.value.map(group => group.rows), [[], []]);
});
