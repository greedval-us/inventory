<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight, FolderClosed, SearchX, SlidersHorizontal } from 'lucide-vue-next';
import DesignIcon from '../appearance/DesignIcon.vue';
import { useRegistryStore } from '../stores/registryStore';
import type { RegistryRow } from './catalog';
import RecordGrid from './RecordGrid.vue';

const store = useRegistryStore();
const props = defineProps<{ pageSections: boolean }>();
const emit = defineEmits<{ edit: [row: RegistryRow]; copied: []; remove: [row: RegistryRow]; 'change-section': [] }>();
const selectedSectionId = ref<number>();
const sectionIndex = computed(() => Math.max(0, store.visibleSections.findIndex(group => group.table.id === selectedSectionId.value)));
const displayedSections = computed(() => props.pageSections
  ? store.visibleSections.slice(sectionIndex.value, sectionIndex.value + 1)
  : store.visibleSections);
const plurals = new Intl.PluralRules('ru');

function changeSection(direction: number) {
  const next = store.visibleSections[sectionIndex.value + direction];
  if (!next) return;
  selectedSectionId.value = next.table.id;
  emit('change-section');
}

function recordCount(total: number) {
  const form = plurals.select(total);
  return total + ' ' + (form === 'one' ? 'запись' : form === 'few' ? 'записи' : 'записей');
}
</script>

<template>
  <div v-if="store.hiddenMatchCount" class="hidden-matches" role="status">
    <SlidersHorizontal :size="15" aria-hidden="true" /><span>Найдено записей в скрытых разделах — {{ store.hiddenMatchCount }}.</span>
    <button type="button" class="registry-link-button" @click="store.showAllSections()">Показать все разделы</button>
  </div>
  <nav v-if="pageSections && store.visibleSections.length > 1" class="section-pagination" aria-label="Переключение разделов">
    <span aria-live="polite" aria-atomic="true">Раздел {{ sectionIndex + 1 }} из {{ store.visibleSections.length }} · {{ displayedSections[0]?.table.name }}</span>
    <div class="pager">
      <button type="button" class="icon-button" aria-label="Предыдущий раздел" title="Предыдущий раздел"
        aria-controls="section-results" :disabled="sectionIndex === 0"
        @click="changeSection(-1)"><ChevronLeft :size="18" aria-hidden="true" /></button>
      <button type="button" class="icon-button" aria-label="Следующий раздел" title="Следующий раздел"
        aria-controls="section-results" :disabled="sectionIndex + 1 >= store.visibleSections.length"
        @click="changeSection(1)"><ChevronRight :size="18" aria-hidden="true" /></button>
    </div>
  </nav>
  <div v-if="store.visibleSections.length" id="section-results" class="section-results">
    <section v-for="group in displayedSections" :key="group.table.id" :data-section-id="group.table.id" class="registry-card"
      :aria-labelledby="'section-title-' + group.table.id">
      <header class="group-heading">
        <span class="group-icon" aria-hidden="true"><DesignIcon name="section" /></span>
        <h2 :id="'section-title-' + group.table.id">
          <RouterLink :to="{ name: 'section', params: { id: group.table.id } }">{{ group.table.name }}</RouterLink>
        </h2>
        <span class="group-count">{{ recordCount(group.total) }}</span>
      </header>
      <RecordGrid :table="group.table" :rows="group.rows" :total="group.total" :offset="group.offset" :page-size="store.pageSize"
        @edit="emit('edit', $event)" @copied="emit('copied')" @remove="emit('remove', $event)" />
    </section>
  </div>
  <div v-else-if="!store.hiddenMatchCount" class="registry-empty">
    <template v-if="!store.collectionFilteredTables.length && store.selectedCollectionIds.length">
      <FolderClosed class="empty-symbol" :size="26" aria-hidden="true" /><h2>В выбранных коллекциях нет разделов</h2>
      <button type="button" class="secondary" @click="store.clearCollectionFilter()">Показать все коллекции</button>
    </template>
    <template v-else-if="!store.shownTablesById.size">
      <FolderClosed class="empty-symbol" :size="26" aria-hidden="true" /><h2>Все разделы скрыты</h2>
      <button type="button" class="secondary" @click="store.showAllSections()">Показать все разделы</button>
    </template>
    <template v-else>
      <SearchX class="empty-symbol" :size="26" aria-hidden="true" /><h2>Совпадений нет</h2>
      <p>Измените запрос или выберите другое поле.</p>
    </template>
  </div>
</template>

<style scoped>
.section-pagination {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 0 3px 4px; color: var(--muted); font-size: .91em; font-variant-numeric: tabular-nums;
}
.section-pagination > span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
</style>
