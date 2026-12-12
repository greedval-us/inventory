<script setup lang="ts">
import { computed } from 'vue';
import { normalizeHexColor } from '../../shared/colors.js';
import type { Cell, TableField } from './catalog';

const props = defineProps<{ field: TableField }>();
const value = defineModel<Cell>({ required: true });
const text = computed({
  get: () => typeof value.value === 'string' ? value.value : '',
  set: (raw: string) => { value.value = raw; },
});
const hintId = computed(() => props.field.hint ? 'record-hint-' + props.field.key : undefined);
const choice = computed({
  get: () => value.value ?? '',
  set: (selected: Cell) => { value.value = selected === '' ? null : selected; },
});
const colorCode = computed({
  get: () => typeof value.value === 'string' ? value.value : '',
  set: (code: string) => { value.value = code.toLowerCase() || null; },
});
const color = computed(() => normalizeHexColor(colorCode.value));
</script>

<template>
  <div class="record-field">
    <label v-if="field.type === 'checkbox' && !field.required" class="check-control">
      <input v-model="value" type="checkbox" :name="field.key" :aria-describedby="hintId" /> {{ field.label }}
    </label>
    <fieldset v-else-if="field.type === 'color'" class="control record-color" :data-color-field="field.key">
      <legend>{{ field.label }} <span v-if="field.required" class="required-mark" aria-hidden="true">*</span></legend>
      <label class="check-control color-toggle">
        <input type="checkbox" :checked="Boolean(colorCode)" :aria-describedby="hintId"
          @change="colorCode = ($event.target as HTMLInputElement).checked ? '#000000' : ''" />
        Заливка
      </label>
      <div class="color-inputs">
        <input type="color" class="record-color-picker" :class="{ unset: !color }" :name="field.key" :disabled="!colorCode"
          :value="color ?? '#000000'" :aria-label="'Выбрать цвет поля «' + field.label + '»' + (color ? '' : ', цвет не выбран')" :aria-describedby="hintId"
          title="Выбрать цвет" @input="colorCode = ($event.target as HTMLInputElement).value" />
        <input v-model.trim="colorCode" type="text" :name="field.key + '_hex'" :data-color-code="field.key"
          :placeholder="field.required ? '#rrggbb' : 'Без цвета'" pattern="#[0-9a-fA-F]{6}" title="Код цвета, например #4285f4"
          :aria-label="'Код цвета поля «' + field.label + '»'" :aria-describedby="hintId"
          :required="field.required" spellcheck="false" autocomplete="off" />
      </div>
    </fieldset>
    <label v-else class="control">
      <span v-if="field.required">{{ field.label }} <span class="required-mark" aria-hidden="true">*</span></span>
      <template v-else>{{ field.label }}</template>
      <select v-if="field.type === 'select' || field.type === 'checkbox'" v-model="choice" :name="field.key"
        :required="field.required" :aria-describedby="hintId">
        <option value="" :disabled="field.required">{{ field.required ? 'Выберите значение' : 'Не выбрано' }}</option>
        <template v-if="field.type === 'checkbox'">
          <option :value="true">Да</option>
          <option :value="false">Нет</option>
        </template>
        <option v-for="option in field.options" :key="option" :value="option">{{ option }}</option>
      </select>
      <!-- Keep the original decimal until the main process checks for rounding. -->
      <input v-else-if="field.type === 'number'" v-model="value" type="text" inputmode="decimal" :name="field.key"
        :required="field.required" :aria-describedby="hintId" />
      <textarea v-else-if="field.type === 'text'" v-model="text" rows="1" :name="field.key"
        :required="field.required" :aria-describedby="hintId" />
      <input v-else v-model="value" :type="field.type === 'datetime' ? 'datetime-local' : field.type" :name="field.key"
        :required="field.required" :aria-describedby="hintId" />
    </label>
    <small v-if="field.hint" :id="hintId" class="field-hint">{{ field.hint }}</small>
  </div>
</template>

<style scoped>
.record-field { min-width: 0; }
.record-field:only-child { grid-column: 1 / -1; }
.record-field:has(> .check-control) { align-self: end; }
.record-color legend { padding: 0; margin-bottom: 4px; }
.color-toggle { width: fit-content; font-weight: 400; }
.color-toggle input { width: auto; min-height: 0; }
.color-inputs { display: flex; align-items: center; gap: 5px; }
.color-inputs .record-color-picker { flex: none; width: 34px; height: 32px; padding: 2px; cursor: pointer; }
.record-color-picker::-webkit-color-swatch-wrapper { padding: 1px; }
.record-color-picker::-webkit-color-swatch { border: 0; border-radius: 4px; }
.record-color-picker.unset {
  background: linear-gradient(135deg, var(--control) 47%, var(--muted) 49% 51%, var(--control) 53%);
}
.record-color-picker.unset::-webkit-color-swatch { opacity: 0; }
.required-mark { color: var(--accent); }
.field-hint { display: block; margin-top: 3px; font-size: 0.8571rem; color: var(--muted); overflow-wrap: anywhere; }
</style>
