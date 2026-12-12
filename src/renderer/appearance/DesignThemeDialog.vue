<script setup lang="ts">
import { ref } from 'vue';
import { Check } from 'lucide-vue-next';
import { DESIGN_THEME_LABELS } from '../../shared/settings.js';
import { useAppearanceStore } from '../stores/appearanceStore';
import ModalPanel from '../registry/ModalPanel.vue';
import DesignEmblem from './DesignEmblem.vue';
import DesignLandscape from './DesignLandscape.vue';

const emit = defineEmits<{ close: [] }>();
const panel = ref<InstanceType<typeof ModalPanel>>();
const appearance = useAppearanceStore();
const choosing = ref(false);

async function choose(designTheme: keyof typeof DESIGN_THEME_LABELS) {
  if (choosing.value) return;
  choosing.value = true;
  await Promise.all([appearance.setAppearance({ designTheme }), panel.value?.finish()]);
  emit('close');
}
</script>

<template>
  <ModalPanel ref="panel" class="design-theme-dialog" title="Темы оформления" :busy="choosing" @close="emit('close')">
    <div class="design-gallery">
      <button v-for="(label, design) in DESIGN_THEME_LABELS" :key="design" type="button"
        :data-design-choice="design" :aria-pressed="design === appearance.appearance.designTheme"
        class="design-card" @click="choose(design)">
        <DesignLandscape :design="design" />
        <span class="design-caption">
          <DesignEmblem :design="design" :size="25" />
          <span>{{ label }}</span>
          <Check v-if="design === appearance.appearance.designTheme" class="current-mark" :size="16" aria-hidden="true" />
        </span>
      </button>
    </div>
  </ModalPanel>
</template>

<style scoped>
.record-dialog.design-theme-dialog { width: min(780px, calc(100% - 28px)); }
.design-gallery {
  min-height: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px; padding: 18px; overflow: auto; overscroll-behavior: contain;
}
.design-card {
  display: flex; flex-direction: column; padding: 0; min-width: 0;
  color: var(--text); background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--design-frame-radius, 10px); overflow: hidden; text-align: start;
}
.design-card:hover { border-color: var(--accent); }
.design-card[aria-pressed="true"] { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.design-card .design-landscape { width: 100%; }
.design-caption {
  display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 7px 10px;
  font-size: 1rem; line-height: 1.2; font-weight: 600; overflow-wrap: anywhere;
}
.design-caption :is(svg, img) { flex: none; }
.current-mark { color: var(--accent); margin-inline-start: auto; }
@media (max-width: 680px) {
  .design-gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; padding: 12px; }
}
@media (max-width: 420px) {
  .design-gallery { grid-template-columns: minmax(0, 1fr); }
}
</style>
