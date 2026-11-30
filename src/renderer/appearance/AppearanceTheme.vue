<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { ChevronDown, Monitor, Moon, Palette, Sun } from 'lucide-vue-next';
import { DESIGN_THEME_LABELS, THEME_LABELS } from '../../shared/settings.js';
import { useAppearanceStore } from '../stores/appearanceStore.js';
import { useThemeStore } from '../stores/themeStore.js';
import DesignLandscape from './DesignLandscape.vue';
import DesignThemeDialog from './DesignThemeDialog.vue';

const appearance = useAppearanceStore();
const store = useThemeStore();
const galleryOpen = ref(false);
const opener = ref<HTMLButtonElement>();
const icons = { system: Monitor, light: Sun, dark: Moon };

async function closeGallery() {
  galleryOpen.value = false;
  await nextTick();
  opener.value?.focus();
}
</script>

<template>
  <fieldset>
    <legend class="settings-title"><span><Palette :size="18" aria-hidden="true" />Тема оформления</span></legend>
    <button ref="opener" type="button" class="design-opener" data-action="choose-design" aria-haspopup="dialog"
      :aria-expanded="galleryOpen" :disabled="!appearance.ready" @click="galleryOpen = true">
      <DesignLandscape :design="appearance.appearance.designTheme" />
      <span>{{ DESIGN_THEME_LABELS[appearance.appearance.designTheme] }}</span>
      <ChevronDown :size="15" aria-hidden="true" />
    </button>
    <fieldset :disabled="!store.ready || store.saving" class="scheme-options" aria-label="Цветовой режим">
      <label v-for="(label, theme) in THEME_LABELS" :key="theme" class="scheme-option">
        <input type="radio" name="theme" :value="theme" :checked="store.theme === theme" @change="store.setTheme(theme)" />
        <span><component :is="icons[theme]" :size="13" aria-hidden="true" />{{ label }}</span>
      </label>
    </fieldset>
  </fieldset>
  <div v-if="store.error">
    <p role="alert" class="form-error">{{ store.error }}</p>
    <button v-if="!store.ready" type="button" class="secondary" @click="store.load">Повторить</button>
  </div>
  <p v-else-if="!store.ready || store.saving" role="status">{{ store.saving ? 'Сохранение темы…' : 'Загрузка темы…' }}</p>
  <DesignThemeDialog v-if="galleryOpen" @close="closeGallery" />
</template>

<style scoped>
.design-opener {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 4px 10px 4px 4px;
  border: 1px solid var(--line); border-radius: var(--design-control-radius, 8px);
  background: var(--control); color: var(--text); font-size: 1rem; font-weight: 600; text-align: start;
}
.design-opener:hover { border-color: var(--accent); }
.design-opener .design-landscape { width: 66px; flex: none; border-radius: 4px; }
.design-opener svg { margin-inline-start: auto; flex: none; color: var(--muted); }
fieldset.scheme-options {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2px; margin-top: 9px;
  padding: 2px; border: 1px solid var(--line); border-radius: var(--design-control-radius, 7px); background: var(--canvas);
}
.scheme-option { min-width: 0; position: relative; cursor: pointer; }
.scheme-option input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.scheme-option span {
  display: flex; align-items: center; justify-content: center; gap: 4px; padding: 4px 1px;
  min-height: 24px; line-height: 1.2; font-size: .88rem; color: var(--muted); border-radius: 4px;
}
.scheme-option svg { flex: none; }
.scheme-option input:checked + span {
  color: var(--nav-active-text); background: var(--nav-active-bg); font-weight: 650;
}
.scheme-option input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: -2px; }
@container (max-width: 23rem) { .scheme-option svg { display: none; } }
@media (max-height: 580px) {
  .design-opener .design-landscape { width: 52px; }
  fieldset.scheme-options { margin-top: 5px; }
}
</style>
