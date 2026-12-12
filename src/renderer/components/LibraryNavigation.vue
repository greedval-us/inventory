<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ChevronRight, FolderOutput, Trash2 } from 'lucide-vue-next';
import { normalizeLabel } from '../../shared/catalogFields.js';
import DesignIcon from '../appearance/DesignIcon.vue';
import { useRegistryStore } from '../stores/registryStore';
import { errorMessage, type TableSchema } from '../registry/catalog';
import SidebarSectionSearch from './SidebarSectionSearch.vue';
import { useSectionDrag, type DropRegion } from './useSectionDrag';

const emit = defineEmits<{ navigate: []; createCollection: []; deleteSection: [table: TableSchema] }>();
const registry = useRegistryStore();
const route = useRoute();
const collapsed = ref(new Set<number>());
const sectionQuery = ref('');
const searchTerm = computed(() => normalizeLabel(sectionQuery.value));
const { draggedSection, hovered, start, finish, over, leave, take, placementClass, overGroup } = useSectionDrag();
const moving = ref(false);
const moveError = ref('');

const sectionsByCollection = computed(() => {
  const groups = new Map<number | null, TableSchema[]>();
  for (const section of registry.sidebarTables) {
    if (searchTerm.value && !normalizeLabel(section.name).includes(searchTerm.value)) continue;
    const id = section.collectionId ?? null;
    const group = groups.get(id);
    if (group) group.push(section);
    else groups.set(id, [section]);
  }
  return groups;
});
const visibleCollections = computed(() => searchTerm.value
  ? registry.sidebarCollections.filter(collection => sectionsByCollection.value.has(collection.id))
  : registry.sidebarCollections);
const collapsibleCollectionIds = computed(() => [...sectionsByCollection.value.keys()].filter(id => id !== null));
const currentCollection = computed(() => {
  if (route.name === 'collection') return Number(route.params.id);
  if (route.name === 'section') return registry.tables.find(table => table.id === Number(route.params.id))?.collectionId;
  if (route.name === 'new-section' && route.query.collection) return Number(route.query.collection);
  return null;
});
watch([currentCollection, () => route.path], ([id]) => { if (id && !searchTerm.value) collapsed.value.delete(id); });

function toggleCollection(id: number) {
  if (collapsed.value.has(id)) collapsed.value.delete(id);
  else collapsed.value.add(id);
}

function collapseAllCollections() {
  for (const id of collapsibleCollectionIds.value) collapsed.value.add(id);
}

async function drop(event: DragEvent, target: DropRegion) {
  const action = take(event, target);
  if (!action || moving.value) return;
  moveError.value = '';
  if (action.kind === 'delete') {
    emit('deleteSection', action.table);
    return;
  }
  moving.value = true;
  try {
    if (action.kind === 'collection') {
      await registry.moveCollection(action.move);
    } else {
      await registry.moveSection(action.move);
      if (!searchTerm.value && action.move.collectionId !== null) collapsed.value.delete(action.move.collectionId);
    }
  } catch (cause) {
    moveError.value = errorMessage(cause, action.kind === 'collection' ? 'Не удалось переместить коллекцию.' : 'Не удалось переместить раздел.');
  } finally {
    moving.value = false;
  }
}
</script>

<template>
  <div class="library-navigation" @dragend="finish">
    <SidebarSectionSearch v-model="sectionQuery" />
    <div id="sidebar-section-tree" class="library-tree">
      <template v-if="visibleCollections.length">
        <div class="collections-header">
          <h2>Коллекции</h2>
          <button v-if="!searchTerm && collapsibleCollectionIds.length" type="button" class="disclosure"
            data-action="collapse-all-collections" aria-label="Свернуть все коллекции" title="Свернуть все коллекции"
            @click="collapseAllCollections">
            <DesignIcon name="collapseAll" />
          </button>
        </div>
        <div v-for="collection in visibleCollections" :key="collection.id" :data-collection-id="collection.id"
          :data-drop-collection="collection.id" class="collection-node"
          :class="[placementClass('collection', collection.id), { 'drop-ready': draggedSection && draggedSection.collectionId !== collection.id, 'drop-over': overGroup(collection.id) }]"
          @dragover="over($event, collection.id)" @dragleave="leave" @drop="drop($event, collection.id)">
          <div class="collection-heading">
            <RouterLink class="nav-item" :title="collection.name" data-action="open-collection"
              :data-drag-collection="collection.id" :draggable="!moving" @dragstart="start($event, collection)"
              :to="{ name: 'collection', params: { id: collection.id } }" @click="emit('navigate')">
              <DesignIcon name="collection" /><span>{{ collection.name }}</span>
            </RouterLink>
            <button v-if="!searchTerm && sectionsByCollection.has(collection.id)" type="button" class="disclosure" data-action="toggle-collection"
              :aria-expanded="!collapsed.has(collection.id)" :aria-controls="'nav-collection-' + collection.id"
              :aria-label="(collapsed.has(collection.id) ? 'Развернуть' : 'Свернуть') + ' коллекцию «' + collection.name + '»'"
              @click="toggleCollection(collection.id)">
              <ChevronRight :size="13" aria-hidden="true" />
            </button>
          </div>
          <div v-if="sectionsByCollection.has(collection.id)" v-show="searchTerm || !collapsed.has(collection.id)"
            :id="'nav-collection-' + collection.id" class="collection-sections">
            <RouterLink v-for="table in sectionsByCollection.get(collection.id)" :key="table.id" class="nav-item"
              :title="table.name" :data-drag-section="table.id" :draggable="!moving" @dragstart="start($event, table)"
              :class="placementClass('section', table.id)" @dragover="over($event, table)" @dragleave="leave" @drop="drop($event, table)"
              :to="{ name: 'section', params: { id: table.id } }" @click="emit('navigate')">
              <DesignIcon name="section" :size="14" /><span>{{ table.name }}</span>
            </RouterLink>
          </div>
        </div>
      </template>
      <div v-if="sectionsByCollection.has(null) || (!searchTerm && !registry.collections.length)" class="ungrouped-node"
        :class="{ 'drop-over': overGroup(null) }"
        @dragover="over($event, null)" @dragleave="leave" @drop="drop($event, null)">
        <h2>{{ registry.collections.length ? 'Без коллекции' : 'Разделы' }}</h2>
        <RouterLink v-for="table in sectionsByCollection.get(null)" :key="table.id" class="nav-item"
          :title="table.name" :data-drag-section="table.id" :draggable="!moving" @dragstart="start($event, table)"
          :class="placementClass('section', table.id)" @dragover="over($event, table)" @dragleave="leave" @drop="drop($event, table)"
          :to="{ name: 'section', params: { id: table.id } }" @click="emit('navigate')">
          <DesignIcon name="section" /><span>{{ table.name }}</span>
        </RouterLink>
      </div>
      <p v-if="searchTerm && !sectionsByCollection.size" class="search-empty" role="status">Разделы не найдены</p>
    </div>
    <div v-if="draggedSection" class="library-actions drop-actions">
      <div v-if="draggedSection.collectionId !== null" class="drop-action" data-action="ungroup-dragged-section"
        :class="{ 'drop-over': overGroup(null) }"
        @dragover="over($event, null)" @dragleave="leave" @drop="drop($event, null)">
        <FolderOutput :size="15" aria-hidden="true" /><span>Без коллекции</span>
      </div>
      <div class="drop-action delete-drop" data-action="delete-dragged-section"
        :class="{ 'drop-over': hovered?.kind === 'delete' }"
        @dragover="over($event, 'delete')" @dragleave="leave" @drop="drop($event, 'delete')">
        <Trash2 :size="15" aria-hidden="true" /><span>Удалить раздел…</span>
      </div>
    </div>
    <div v-else class="library-actions">
      <RouterLink class="nav-item" data-action="new-section"
        :to="{ name: 'new-section', query: currentCollection ? { collection: currentCollection } : {} }" @click="emit('navigate')">
        <DesignIcon name="add" /><span>Создать раздел</span>
      </RouterLink>
      <button type="button" class="nav-item" data-action="new-collection" @click="emit('createCollection')">
        <DesignIcon name="newCollection" /><span>Создать коллекцию</span>
      </button>
      <button v-if="registry.schemaError" type="button" class="secondary" @click="registry.refreshTables()">Загрузить разделы</button>
    </div>
    <p v-if="moveError" class="move-error" role="alert">{{ moveError }}</p>
  </div>
</template>

<style scoped>
.library-navigation { display: flex; flex-direction: column; min-height: 0; margin-block: 20px 8px; }
.library-tree { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 1px; min-height: 0; overflow: auto; }
.search-empty { margin: 3px 10px 8px; color: var(--muted); font-size: 0.9286rem; }
h2 { margin: 0 10px 5px; font-size: 0.8214rem; font-weight: 640; color: var(--muted); letter-spacing: .005em; }
.collections-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; }
.collections-header h2 { margin-bottom: 0; }
.collections-header .disclosure { border-radius: var(--design-control-radius, 6px); }
.collection-node + .ungrouped-node { margin-top: 12px; }
.collection-node, .ungrouped-node { border-radius: 7px; }
.drop-ready > .collection-heading { outline: 1px dashed var(--line); outline-offset: -1px; border-radius: inherit; }
.drop-over { background: var(--tint); outline: 2px solid var(--accent); outline-offset: -2px; }
.drop-over > .collection-heading { outline: 0; }
.drop-before, .drop-after { position: relative; }
.drop-before::before, .drop-after::after {
  content: ''; position: absolute; z-index: 1; inset-inline: 2px; height: 3px;
  border-radius: 2px; background: var(--accent); pointer-events: none;
}
.drop-before::before { top: 0; }
.drop-after::after { bottom: 0; }
.nav-item[draggable="true"] { cursor: grab; }
.drop-actions { gap: 4px; }
.drop-action { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 5px 9px; border: 1px dashed var(--line); border-radius: 7px; color: var(--accent); font-size: 0.9286rem; }
.delete-drop { color: var(--danger); }
.delete-drop.drop-over { background: color-mix(in srgb, var(--danger) 10%, var(--surface)); outline-color: var(--danger); }
.move-error { margin: 5px 8px; font-size: 0.8571rem; color: var(--danger); overflow-wrap: anywhere; }
.collection-heading { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
.disclosure { display: grid; place-items: center; width: 24px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--muted); }
.disclosure:hover { background: var(--tint); color: var(--accent); }
.disclosure svg { transition: transform 140ms var(--ease); }
.disclosure[aria-expanded="true"] svg { transform: rotate(90deg); }
.disclosure:focus-visible { outline-offset: -2px; }
.collection-sections { display: grid; margin-inline-start: 17px; padding-inline-start: 2px; border-inline-start: 1px solid var(--line); }
.library-actions { display: grid; flex: none; gap: 1px; padding-top: 3px; }
.library-actions .nav-item { color: var(--accent); }
.library-actions button.nav-item { background: transparent; border: 0; text-align: start; }
@media (--compact-sidebar) {
  .library-navigation { margin-block: 8px; }
}
</style>
