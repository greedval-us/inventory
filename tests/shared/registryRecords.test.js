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
  test(`the old ${label} pager cannot skip the first page of a new search`, async t => {
    const started = Promise.withResolvers();
    const response = Promise.withResolvers();
    const requests = [];
    const load = input => {
      requests.push(input);
      if (requests.length === 1) return Promise.resolve(id === null ? [{ ...grouped[0], total: 2 }] : { ...page, total: 2 });
      started.resolve(input);
      return response.promise;
    };
    const { records } = setup(t, { searchRecords: load, searchRecordGroups: load }, id);
    records.setPageSize(1);
    await records.loadRows();
    records.search('Document');
    records.goToPage(1, 1);
    assert.equal(requests.length, 1, 'Click during the search delay must leave the timer intact');
    const input = await started.promise;
    assert.equal(input.query, 'Document');
    assert.equal(id === null ? input.offsets[1] ?? 0 : input.offset, 0);
    records.goToPage(1, 1);
    assert.equal(requests.length, 2, 'Click while waiting for search results must be ignored');
    response.resolve(id === null ? grouped : page);
    await response.promise;
    assert.equal(records.loading.value, false);
  });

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

test('changing page capacity keeps the first record and leaves preceding records reachable', async t => {
  const allRows = Array.from({ length: 21 }, (_, id) => ({ ...row, id }));
  const { records } = setup(t, { searchRecords: async ({ offset, limit }) => ({
    total: allRows.length, rows: allRows.slice(offset, offset + limit),
  }) });
  records.setPageSize(7);
  await records.loadRows();
  await records.goToPage(1, 1);
  await records.setPageSize(3);
  assert.deepEqual(records.rows.value.map(item => item.id), [7, 8, 9]);
  await records.goToPage(1, 1);
  assert.equal(records.offset.value, 10);
  await records.goToPage(1, -1);
  assert.equal(records.offset.value, 7);
  await records.goToPage(1, -1);
  assert.deepEqual(records.rows.value, allRows.slice(0, 7), 'Back restores the entire preceding page');
  await records.goToPage(1, 1);
  records.clearPageHistory();
  await records.setPageSize(3);
  await records.goToPage(1, -1);
  assert.deepEqual(records.rows.value.map(item => item.id), [4, 5, 6], 'Back uses the new viewport capacity');

  await records.goToPage(1, 1);
  assert.equal(records.offset.value, 7);
  records.clearPageHistory();
  await records.setPageSize(21);
  assert.equal(records.offset.value, 7);
  assert.deepEqual(records.rows.value, allRows.slice(7));
  await records.goToPage(1, -1);
  assert.deepEqual(records.rows.value, allRows);
  assert.equal(records.offset.value, 0);
});

test('a resized grouped view preserves each current start independently', async t => {
  const { records } = setup(t, { searchRecordGroups: async ({ offsets, limit, tableIds = [1, 2] }) =>
    tableIds.map(tableId => {
      const total = tableId === 1 ? 11 : 20;
      const offset = offsets[tableId] ?? 0;
      const rows = Array.from({ length: Math.min(limit, total - offset) }, (_, i) => ({ ...row, tableId, id: offset + i }));
      return { tableId, rows, total, offset };
    }),
  }, null);
  records.setPageSize(4);
  await records.loadRows();
  await records.goToPage(1, 1);
  await records.goToPage(1, 1);
  await records.goToPage(2, 1);
  await records.setPageSize(3);
  assert.deepEqual(records.groups.value.map(group => group.offset), [8, 4]);
  await records.goToPage(1, -1);
  assert.deepEqual(records.groups.value.map(group => [group.offset, group.rows.length]), [[4, 4], [4, 4]]);
  await records.goToPage(1, 1);
  records.clearPageHistory();
  await records.setPageSize(12);
  assert.deepEqual(records.groups.value.map(group => [group.offset, group.rows.length]), [[8, 3], [4, 12]]);
  await records.goToPage(1, -1);
  assert.deepEqual(records.groups.value.map(group => [group.offset, group.rows.length]), [[0, 11], [4, 12]]);
});

test('deleting the current tail restores a valid page with a path back to the first record', async t => {
  const allRows = Array.from({ length: 10 }, (_, id) => ({ ...row, id }));
  const { records } = setup(t, { searchRecords: async ({ offset, limit }) => ({
    total: allRows.length, rows: allRows.slice(offset, offset + limit),
  }) });
  records.setPageSize(4);
  await records.loadRows();
  await records.goToPage(1, 1);
  await records.goToPage(1, 1);
  allRows.splice(5);
  await records.loadRows();
  assert.deepEqual(records.rows.value, allRows.slice(4));
  await records.goToPage(1, -1);
  assert.equal(records.offset.value, 0);
  assert.deepEqual(records.rows.value, allRows.slice(0, 4));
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
