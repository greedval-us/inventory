<script setup lang="ts">
import { computed } from 'vue';
import { Type } from 'lucide-vue-next';
import type { Appearance } from '../../shared/inventoryApi';
import { useAppearanceStore } from '../stores/appearanceStore';
import { FONT_LABELS, FONT_SIZES } from '../../shared/settings.js';

const store = useAppearanceStore();
const fontFamily = computed<Appearance['fontFamily']>({
  get: () => store.appearance.fontFamily,
  set: fontFamily => store.setAppearance({ fontFamily }),
});
const fontSize = computed<Appearance['fontSize']>({
  get: () => store.appearance.fontSize,
  set: fontSize => store.setAppearance({ fontSize }),
});
</script>

<template>
  <fieldset class="appearance-section" :disabled="!store.ready">
    <legend class="settings-title"><span><Type :size="18" aria-hidden="true" />Текст интерфейса</span></legend>
    <div class="type-controls">
      <label class="control type-row">
        <span>Шрифт</span>
        <select v-model="fontFamily" name="fontFamily">
          <option v-for="(label, id) in FONT_LABELS" :key="id" :value="id">{{ label }}</option>
        </select>
      </label>
      <label class="control type-row">
        <span>Размер, px</span>
        <select v-model="fontSize" name="fontSize">
          <option v-for="size in FONT_SIZES" :key="size" :value="size">{{ size }}</option>
        </select>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.type-controls { display: grid; gap: 10px; }
.type-row { display: grid; grid-template-columns: minmax(72px, .65fr) minmax(125px, 1.35fr); align-items: center; gap: 8px; }
.type-row > span { font-size: .9286rem; font-weight: 550; }
@container (max-width: 240px) { .type-row { grid-template-columns: minmax(0, 1fr); gap: 3px; } }
</style>
