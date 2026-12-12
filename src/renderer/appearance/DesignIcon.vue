<script setup lang="ts">
import { computed } from 'vue';
import { BookOpen, ChevronsDownUp, Copy, FileInput, FileSpreadsheet, Folder, Info, LayoutGrid, LibraryBig, Plus, Settings, Settings2 } from 'lucide-vue-next';
import { useAppearanceStore } from '../stores/appearanceStore';
import { designGlyphs } from './designGlyphs';

const standard = {
  library: LayoutGrid, section: Folder, collection: BookOpen, newCollection: LibraryBig, collapseAll: ChevronsDownUp, add: Plus,
  copy: Copy, export: FileSpreadsheet, import: FileInput, configure: Settings2, settings: Settings, info: Info,
};
const props = withDefaults(defineProps<{ name: keyof typeof standard; size?: number }>(), { size: 16 });
const appearance = useAppearanceStore();
const design = computed(() => appearance.appearance.designTheme);
const glyphs = computed(() => design.value === 'standard' ? undefined : designGlyphs[design.value]);
const glyph = computed(() => {
  const set = glyphs.value;
  if (!set) return '';
  if (props.name === 'newCollection') return set.collection;
  if (props.name === 'export' || props.name === 'import') return set.sheet;
  return set[props.name];
});
</script>

<template>
  <component :is="standard[name]" v-if="!glyphs" :size="size" :data-design-icon="name" aria-hidden="true" />
  <svg v-else :data-design-icon="name" :data-icon-theme="design" :width="size" :height="size" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"
    :stroke-linecap="design === 'cyberpunk' || design === 'sith' ? 'square' : 'round'" aria-hidden="true" focusable="false">
    <path :d="glyph" :transform="name === 'newCollection' ? 'translate(0 1) scale(.78)' : undefined" />
    <path v-if="name === 'newCollection'" d="M18 13v9m-4.5-4.5h9" />
    <path v-else-if="name === 'export'" d="M13 17h8m-4-4 4 4-4 4" />
    <path v-else-if="name === 'import'" d="M21 16h-8m4-4-4 4 4 4" />
  </svg>
</template>
