<script setup lang="ts">
import { Type } from 'lucide-vue-next';
import { useAppearanceStore } from '../stores/appearanceStore.js';
import { FONT_LABELS, FONT_SIZES } from '../../shared/settings.js';

const store = useAppearanceStore();
</script>

<template>
  <fieldset class="appearance-section" :disabled="!store.ready">
    <legend class="settings-title"><span><Type :size="18" aria-hidden="true" />Текст интерфейса</span></legend>
    <div class="type-controls">
      <label class="control type-row">
        <span>Шрифт</span>
        <select name="fontFamily" :value="store.appearance.fontFamily"
          @change="store.setAppearance({ fontFamily: ($event.target as HTMLSelectElement).value })">
          <option v-for="(label, id) in FONT_LABELS" :key="id" :value="id">{{ label }}</option>
        </select>
      </label>
      <label class="control type-row">
        <span>Размер, px</span>
        <select name="fontSize" :value="store.appearance.fontSize"
          @change="store.setAppearance({ fontSize: Number(($event.target as HTMLSelectElement).value) })">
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
