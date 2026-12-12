import { nextTick, onScopeDispose, shallowRef, watch } from 'vue';
import type { Router } from 'vue-router';

interface PreferenceStore {
  load(): Promise<void> | undefined;
}

interface StartupDependencies {
  theme: PreferenceStore;
  appearance: PreferenceStore;
  registry: { loading: boolean };
  router: Pick<Router, 'currentRoute' | 'isReady'>;
}

export function useStartupScreen({ theme, appearance, registry, router }: StartupDependencies,
  document: Document = globalThis.document) {
  const preferencesSettled = shallowRef(false);
  const routeReady = shallowRef(false);
  let started = false;
  let stopped = false;

  function setMessage(text: string) {
    const message = document.getElementById('startup-message');
    if (message) message.textContent = text;
  }

  function finish() {
    stopped = true;
    stopWatching();
    const app = document.getElementById('app');
    app?.removeAttribute('inert');
    app?.removeAttribute('aria-hidden');
    document.getElementById('startup-screen')?.remove();
  }

  const stopWatching = watch(
    [preferencesSettled, routeReady, () => registry.loading, () => router.currentRoute.value.name],
    () => {
      if (!started || stopped) return;
      if (!preferencesSettled.value) {
        setMessage('Загружаем настройки…');
        return;
      }
      if (!routeReady.value) {
        setMessage('Готовим интерфейс…');
        return;
      }
      const route = router.currentRoute.value.name;
      if ((route === 'home' || route === 'section' || route === 'collection') && registry.loading) {
        setMessage('Открываем реестр…');
        return;
      }
      finish();
    },
    { flush: 'post' },
  );

  onScopeDispose(() => {
    stopped = true;
    stopWatching();
  });

  function start() {
    if (started || stopped) return;
    started = true;
    setMessage('Загружаем настройки…');
    Promise.allSettled([
      Promise.resolve().then(() => theme.load()),
      Promise.resolve().then(() => appearance.load()),
    ]).then(() => {
      if (!stopped) preferencesSettled.value = true;
    });
    Promise.resolve().then(() => router.isReady()).then(async () => {
      // The initial route must mount before its registry loading state is inspected.
      await nextTick();
      if (!stopped) routeReady.value = true;
    }).catch(() => {
      if (stopped) return;
      stopped = true;
      stopWatching();
      const screen = document.getElementById('startup-screen');
      screen?.setAttribute('data-state', 'error');
      screen?.setAttribute('aria-busy', 'false');
      setMessage('Не удалось открыть приложение. Закройте окно и запустите Inventory снова.');
    });
  }

  return { start };
}
