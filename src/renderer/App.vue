<script setup lang="ts">
import { onMounted, ref, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import Sidebar from './components/Sidebar.vue';
import { useThemeStore } from './stores/themeStore.js';
import { useAppearanceStore } from './stores/appearanceStore.js';
import { applyAppearance } from './appearance/applyAppearance.js';
import { useRegistryStore } from './stores/registryStore';
import { useStartupScreen } from './startup/useStartupScreen';

const theme = useThemeStore();
const appearance = useAppearanceStore();
const workspace = ref<HTMLElement>();
const workspaceWidth = ref<string>();

function onSidebarResize(active: boolean) {
  // Move the workspace with the divider, then reflow its tables once on release.
  workspaceWidth.value = active && workspace.value ? workspace.value.offsetWidth + 'px' : undefined;
}

const startup = useStartupScreen({ theme, appearance, registry: useRegistryStore(), router: useRouter() });
watchEffect(() => { document.documentElement.dataset.theme = theme.theme; });
watchEffect(() => { applyAppearance(document.documentElement, appearance.appearance); });
onMounted(startup.start);
</script>

<template>
  <div class="app-shell">
    <Sidebar @resizing="onSidebarResize" />
    <main ref="workspace" class="workspace" :style="{ width: workspaceWidth }">
      <RouterView v-slot="{ Component }">
        <component :is="Component" class="workspace-page" />
      </RouterView>
    </main>
  </div>
</template>
