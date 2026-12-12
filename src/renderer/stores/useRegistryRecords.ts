import { onScopeDispose, ref, shallowRef, type Ref } from 'vue';
import { DEFAULT_PAGE_SIZE, lastPageOffset } from '../../shared/registryPaging.js';
import { getDesktopApi } from '../infrastructure/desktopApi.js';
import { errorMessage, type ColumnSort, type RecordGroup, type RegistryRow } from '../registry/catalog';

const SEARCH_DELAY_MS = 180;

export function useRegistryRecords(tableId: Ref<number | null>, collectionId: Ref<number | null>,
  sorts: Ref<Record<number, ColumnSort>>, ready: Ref<boolean>) {
  const rows = shallowRef<RegistryRow[]>([]);
  const groups = shallowRef<RecordGroup[]>([]);
  const total = ref(0);
  const pageSize = ref(DEFAULT_PAGE_SIZE);
  const offset = ref(0);
  let offsets: Record<number, number> = {};
  const previousPages = new Map<number, number[]>();
  const field = ref('');
  const query = ref('');
  const error = ref('');
  const loading = ref(true);
  let revision = 0;
  let pendingLoads = 0;
  let timer: ReturnType<typeof setTimeout>;

  function clearPageHistory() {
    previousPages.clear();
  }

  function clearRecords() {
    clearTimeout(timer);
    revision++;
    rows.value = [];
    groups.value = [];
    offsets = {};
    offset.value = 0;
    clearPageHistory();
    total.value = 0;
    loading.value = false;
  }
  onScopeDispose(clearRecords);

  function setOffset(id: number, value: number) {
    offsets[id] = value;
    const starts = previousPages.get(id);
    while (starts?.length) {
      const last = starts.at(-1);
      if (last === undefined || last < value) break;
      starts.pop();
    }
  }

  async function loadRows({ keepResults = false, groupId }: { keepResults?: boolean; groupId?: number } = {}) {
    if (!ready.value) return;
    const current = ++revision;
    pendingLoads++;
    clearTimeout(timer);
    if (!keepResults) loading.value = true;
    error.value = '';
    try {
      const filter = { field: field.value || null, query: query.value, limit: pageSize.value };
      const id = tableId.value;
      if (id === null) {
        rows.value = [];
        offset.value = 0;
        total.value = 0;
        const result: RecordGroup[] = await getDesktopApi().searchRecordGroups({
          ...filter, collectionId: collectionId.value, offsets: { ...offsets }, sorts: sorts.value,
          ...(groupId === undefined ? {} : { tableIds: [groupId] }),
        });
        if (current !== revision) return;
        groups.value = groupId === undefined ? result
          : groups.value.flatMap(group => group.tableId === groupId ? result : [group]);
        for (const group of result) setOffset(group.tableId, group.offset);
      } else {
        groups.value = [];
        const start = offsets[id] ?? 0;
        const page = await getDesktopApi().searchRecords({
          ...filter, tableId: id, offset: start, sort: sorts.value[id] ?? null,
        });
        if (current !== revision) return;
        total.value = page.total;
        if (start && start >= page.total) {
          setOffset(id, lastPageOffset(page.total, pageSize.value));
          await loadRows();
          return;
        }
        offset.value = start;
        rows.value = page.rows;
      }
    } catch (cause) {
      if (current === revision) error.value = errorMessage(cause, 'Не удалось прочитать записи.');
    } finally {
      pendingLoads--;
      if (current === revision) loading.value = false;
    }
  }

  function beginSearch(value: string) {
    revision++;
    clearTimeout(timer);
    loading.value = true;
    query.value = value;
    offsets = {};
    clearPageHistory();
  }

  function selectField(value: string) {
    field.value = value;
    offsets = {};
    clearPageHistory();
    return loadRows();
  }

  function search(value: string) {
    beginSearch(value);
    if (ready.value) timer = setTimeout(loadRows, SEARCH_DELAY_MS);
  }

  function resetSearch() {
    query.value = '';
    return selectField('');
  }

  function goToPage(id: number, direction: -1 | 1) {
    // A new search keeps the old grid visible until its first page arrives.
    if (loading.value) return;
    const group = groups.value.find(group => group.tableId === id);
    const start = group?.offset ?? offset.value;
    if (pendingLoads && (offsets[id] ?? 0) !== start) return;
    const starts = previousPages.get(id) ?? [];
    const oldSize = pageSize.value;
    if (direction === 1) {
      if (starts.at(-1) !== start) starts.push(start);
      previousPages.set(id, starts);
      setOffset(id, start + (group?.rows ?? rows.value).length);
    } else {
      // The distance between visited starts is the number of records that fit on that page.
      const previous = starts.at(-1);
      if (previous !== undefined) pageSize.value = start - previous;
      setOffset(id, previous ?? Math.max(0, start - pageSize.value));
    }
    const sameSize = oldSize === pageSize.value;
    return loadRows({ keepResults: sameSize, ...(sameSize && group && !pendingLoads ? { groupId: id } : {}) });
  }

  function setPageSize(size: number) {
    if (size === pageSize.value) return;
    const smallerPage = Math.min(size, pageSize.value);
    const needsReload = tableId.value == null
      ? groups.value.some(group => group.total - group.offset > smallerPage)
      : total.value - offset.value > smallerPage;
    pageSize.value = size;
    return ready.value && needsReload ? loadRows({ keepResults: true }) : undefined;
  }

  return { rows, groups, total, offset, pageSize, field, query, error, loading, loadRows,
    beginSearch, clearRecords, clearPageHistory, setOffset, selectField, search, resetSearch, goToPage, setPageSize };
}
