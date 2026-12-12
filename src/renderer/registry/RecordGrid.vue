<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef } from 'vue';
import { ChevronLeft, ChevronRight, Copy, Images, Paperclip, Pencil, Trash2 } from 'lucide-vue-next';
import { normalizeHexColor } from '../../shared/colors.js';
import { contrastingInk } from '../appearance/applyAppearance';
import { getDesktopApi } from '../infrastructure/desktopApi.js';
import { useRegistryStore } from '../stores/registryStore';
import { displayCell, errorMessage, type Attachment, type Cell, type RegistryRow, type TableField, type TableSchema } from './catalog';
import { PhotoPreviewDialog } from './asyncDialogs';
import SortableColumnHeader from './SortableColumnHeader.vue';
import { useColumnLayout } from './useColumnLayout';

const props = defineProps<{ table: TableSchema; rows: RegistryRow[]; total: number; offset: number; pageSize: number }>();
const store = useRegistryStore();
const sort = computed(() => store.sorts[props.table.id]);
const grid = useTemplateRef<HTMLTableElement>('grid');
const { layout, preview, cancel } = useColumnLayout(grid, () => props.table, () => store.columnWidths[props.table.id]);
const emit = defineEmits<{ edit: [row: RegistryRow]; copied: []; remove: [row: RegistryRow] }>();
type PhotoList = [Attachment, ...Attachment[]];
const photos = shallowRef<{ recordId: number; fieldKey: string; files: PhotoList }>();
const copying = ref(new Set<number>());
const copyError = ref('');
const colorFields = computed(() => props.table.fields.filter(field => field.type === 'color'));

function rowStyle(row: RegistryRow) {
  for (const field of colorFields.value) {
    const color = normalizeHexColor(row.values[field.key]);
    if (color) return { '--row-surface': color, '--row-ink': contrastingInk(color) };
  }
  return undefined;
}

function hasFiles(value: Cell | undefined): value is PhotoList {
  return Array.isArray(value) && value.length > 0;
}

function openFiles(row: RegistryRow, field: TableField) {
  const files = row.values[field.key];
  if (field.fileKind === 'image' && hasFiles(files)) {
    photos.value = { recordId: row.id, fieldKey: field.key, files };
  } else {
    emit('edit', row);
  }
}

async function copy(row: RegistryRow) {
  if (copying.value.has(row.id)) return;
  copying.value.add(row.id);
  copyError.value = '';
  try {
    await getDesktopApi().copyRecord({ tableId: row.tableId, id: row.id });
    await store.loadRows({ keepResults: true });
    emit('copied');
  } catch (cause) {
    copyError.value = errorMessage(cause, 'Не удалось скопировать запись.');
  } finally {
    copying.value.delete(row.id);
  }
}

function resize(key: string, width: number) {
  preview(key, width);
  store.resizeColumn(props.table.id, key, width);
  cancel();
}
</script>

<template>
  <p v-if="store.sortError?.tableId === table.id" role="alert" class="form-error">{{ store.sortError.message }}</p>
  <p v-if="store.widthError?.tableId === table.id" role="alert" class="form-error">{{ store.widthError.message }}</p>
  <p v-if="copyError" role="alert" class="form-error">{{ copyError }}</p>
  <nav v-if="offset > 0 || total > pageSize" class="grid-pagination" :aria-label="'Страницы раздела «' + table.name + '»'">
    <span aria-live="polite" aria-atomic="true">{{ offset + 1 }}–{{ offset + rows.length }} из {{ total }}</span>
    <div class="pager">
      <button type="button" class="icon-button" :aria-label="'Предыдущая страница — ' + table.name"
        :aria-controls="'record-grid-' + table.id" :disabled="store.loading || offset === 0"
        @click="store.goToPage(table.id, -1)"><ChevronLeft :size="18" aria-hidden="true" /></button>
      <button type="button" class="icon-button" :aria-label="'Следующая страница — ' + table.name"
        :aria-controls="'record-grid-' + table.id" :disabled="store.loading || offset + rows.length >= total"
        @click="store.goToPage(table.id, 1)"><ChevronRight :size="18" aria-hidden="true" /></button>
    </div>
  </nav>
  <div class="grid-scroll" role="region" :aria-label="table.name" tabindex="0">
    <table :id="'record-grid-' + table.id" ref="grid" class="record-grid" :class="{ 'custom-columns': layout }"
      :style="layout ? { width: layout.total + 'px' } : undefined" :aria-label="table.name">
      <colgroup v-if="layout">
        <col v-for="(width, index) in layout.widths" :key="table.fields[index]?.key" :style="{ width: width + 'px' }" />
        <col :style="{ width: layout.actions + 'px' }" />
      </colgroup>
      <thead><tr>
        <SortableColumnHeader v-for="(field, index) in table.fields" :key="table.id + '/' + field.key"
          :field="field" :sort="sort" :width="layout?.widths[index]"
          @change="store.sortBy(table.id, field.key)" @preview="preview(field.key, $event)"
          @resize="resize(field.key, $event)" @cancel="cancel" />
        <th scope="col" class="row-actions">Действия</th>
      </tr></thead>
      <tbody><tr v-for="row in rows" :key="row.id" :style="rowStyle(row)">
        <td v-for="field in table.fields" :key="field.key" :data-kind="field.type">
          <button v-if="field.type === 'files' && hasFiles(row.values[field.key])"
            type="button" class="cell-files" aria-haspopup="dialog" :data-action="field.fileKind === 'image' ? 'view-photos' : 'view-attachments'"
            :title="displayCell(field.type, row.values[field.key])" @click="openFiles(row, field)">
            <component :is="field.fileKind === 'image' ? Images : Paperclip" :size="13" aria-hidden="true" />
            <span>{{ displayCell(field.type, row.values[field.key]) }}</span>
          </button>
          <span v-else class="cell-value" :class="{ 'cell-flag': field.type === 'checkbox' && row.values[field.key] != null,
            enabled: field.type === 'checkbox' && row.values[field.key] === true }">{{ displayCell(field.type, row.values[field.key]) }}</span>
        </td>
        <td class="row-actions"><div>
          <button type="button" class="icon-button" data-action="edit-record"
            :aria-label="'Редактировать запись ' + row.id" title="Редактировать запись" @click="emit('edit', row)"><Pencil :size="14" /></button>
          <button type="button" class="icon-button" data-action="copy-record" :disabled="copying.has(row.id)"
            :aria-label="'Копировать запись ' + row.id" title="Копировать запись" @click="copy(row)"><Copy :size="14" aria-hidden="true" /></button>
          <button type="button" class="icon-button" data-action="delete-record"
            :aria-label="'Удалить запись ' + row.id" title="Удалить запись" @click="emit('remove', row)"><Trash2 :size="14" /></button>
        </div></td>
      </tr>
      <tr v-if="!rows.length"><td :colspan="table.fields.length + 1" class="empty-section">Записей пока нет</td></tr>
      </tbody>
    </table>
  </div>
  <PhotoPreviewDialog v-if="photos" :files="photos.files" :initial-id="photos.files[0].id" :table-id="table.id"
    :record-id="photos.recordId" :field-key="photos.fieldKey" @close="photos = undefined" />
</template>

<style scoped>
.cell-value:not(.cell-flag) {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--record-preview-lines, none); overflow: hidden;
}
.cell-files {
  display: flex; align-items: baseline; gap: 5px; max-width: 100%; padding: 0;
  border: 0; background: transparent; color: var(--row-ink, var(--accent)); font: inherit; text-align: start;
}
.cell-files svg { flex: none; align-self: flex-start; margin-top: 2px; }
.cell-files span {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  overflow: hidden; overflow-wrap: anywhere;
}
.cell-files:hover span { text-decoration: underline; }
</style>
