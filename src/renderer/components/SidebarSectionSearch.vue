<script setup lang="ts">
import { ref } from 'vue';
import { Search, X } from 'lucide-vue-next';

const query = defineModel<string>({ required: true });
const input = ref<HTMLInputElement>();

function clear() {
  query.value = '';
  input.value?.focus();
}

function onEscape(event: KeyboardEvent) {
  if (!query.value) return;
  event.preventDefault();
  event.stopPropagation();
  clear();
}
</script>

<template>
  <div class="sidebar-search" role="search" aria-label="Поиск разделов">
    <Search :size="15" aria-hidden="true" />
    <input ref="input" v-model="query" type="search" placeholder="Найти раздел"
      aria-label="Найти раздел по названию" data-action="search-sidebar-sections"
      aria-controls="sidebar-section-tree" @keydown.esc="onEscape" />
    <button v-if="query" type="button" data-action="clear-sidebar-search"
      aria-label="Очистить поиск разделов" title="Очистить поиск" @click="clear">
      <X :size="14" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.sidebar-search {
  display: flex; flex: none; align-items: center; gap: 6px; margin: 0 2px 10px; padding-inline: 8px 3px;
  border: 1px solid var(--line); border-radius: var(--design-control-radius, 7px);
  background: var(--control); color: var(--muted);
}
.sidebar-search:focus-within { border-color: var(--accent); outline: 1px solid var(--accent); }
.sidebar-search svg { flex: none; }
input {
  flex: 1; min-width: 0; min-height: 30px; padding: 0; border: 0;
  background: transparent; color: var(--text); font-size: 0.9286rem;
}
input:focus { outline: none; }
input::placeholder { color: var(--muted); }
input::-webkit-search-cancel-button { display: none; }
button {
  display: grid; flex: none; place-items: center; width: 24px; height: 24px; padding: 0;
  border: 0; border-radius: 5px; background: transparent; color: var(--muted);
}
button:hover { background: var(--tint); color: var(--accent); }
button:focus-visible { outline-offset: -2px; }
</style>
