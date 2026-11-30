<script setup lang="ts">
import { onMounted, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import Sidebar from './components/Sidebar.vue';
import { useThemeStore } from './stores/themeStore.js';
import { useAppearanceStore } from './stores/appearanceStore.js';
import { applyAppearance } from './appearance/applyAppearance.js';
import { useRegistryStore } from './stores/registryStore';
import { useStartupScreen } from './startup/useStartupScreen';

const theme = useThemeStore();
const appearance = useAppearanceStore();
const startup = useStartupScreen({ theme, appearance, registry: useRegistryStore(), router: useRouter() });
watchEffect(() => { document.documentElement.dataset.theme = theme.theme; });
watchEffect(() => { applyAppearance(document.documentElement, appearance.appearance); });
onMounted(startup.start);
</script>

<template>
  <div class="app-shell">
    <Sidebar />
    <main class="workspace">
      <RouterView v-slot="{ Component }">
        <component :is="Component" class="workspace-page" />
      </RouterView>
    </main>
  </div>
</template>
