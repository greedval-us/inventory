import { ref, shallowRef, type ShallowRef } from 'vue';
import { getDesktopApi } from '../infrastructure/desktopApi.js';
import { errorMessage, type Collection, type CollectionMove, type TableSchema } from '../registry/catalog';

export function useCatalogSchema() {
  const tables = shallowRef<TableSchema[]>([]);
  const collections = shallowRef<Collection[]>([]);
  const sidebarTables = shallowRef<TableSchema[]>([]);
  const sidebarCollections = shallowRef<Collection[]>([]);
  const schemaError = ref('');
  let listing: Promise<void> | undefined;

  function refreshTables(fresh = false): Promise<void> {
    if (listing) return fresh === true ? listing.then(() => refreshTables()) : listing;
    schemaError.value = '';
    listing = Promise.resolve().then(() => {
      const api = getDesktopApi();
      return Promise.all([api.listTables(), api.listCollections()]);
    })
      .then(([sections, items]) => {
        sidebarTables.value = sections;
        sidebarCollections.value = items;
        tables.value = [...sidebarTables.value].sort((left, right) => left.id - right.id);
        collections.value = [...sidebarCollections.value].sort((left, right) => left.id - right.id);
      })
      .catch(cause => { schemaError.value = errorMessage(cause, 'Не удалось загрузить разделы и коллекции.'); })
      .finally(() => { listing = undefined; });
    return listing;
  }

  async function reorderSidebar<T extends Collection>(list: ShallowRef<T[]>, move: CollectionMove) {
    // A schema read started before the write may still hold the old order.
    if (listing) await listing;
    if (move.id === move.anchorId) return;
    const ordered = [...list.value];
    const index = ordered.findIndex(item => item.id === move.id);
    const item = ordered[index];
    if (!item) return refreshTables(true);
    ordered.splice(index, 1);
    const anchor = ordered.findIndex(entry => entry.id === move.anchorId);
    if (anchor < 0) return refreshTables(true);
    ordered.splice(move.placement === 'before' ? anchor : anchor + 1, 0, item);
    list.value = ordered;
  }

  return { tables, collections, sidebarTables, sidebarCollections, schemaError, refreshTables, reorderSidebar };
}
