import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import type { Appearance } from '../../shared/inventoryApi';
import { DEFAULT_APPEARANCE, validateAppearance } from '../../shared/settings.js';
import { getDesktopApi } from '../infrastructure/desktopApi.js';

const keys = Object.keys(DEFAULT_APPEARANCE) as (keyof Appearance)[];

export const useAppearanceStore = defineStore('appearance', () => {
  const appearance = shallowRef<Appearance>(DEFAULT_APPEARANCE);
  const customized = computed(() => keys.some(key => appearance.value[key] !== DEFAULT_APPEARANCE[key]));
  const ready = ref(false);
  const saving = ref(false);
  const error = ref('');
  let saved: Appearance = DEFAULT_APPEARANCE;
  let loading: Promise<void> | undefined;
  let revision = 0;
  let writes = Promise.resolve();

  function load() {
    if (ready.value || loading) return loading;
    error.value = '';
    loading = Promise.resolve().then(() => getDesktopApi().getAppearance())
      .then(value => {
        saved = validateAppearance(value);
        appearance.value = saved;
        ready.value = true;
      })
      .catch(() => { error.value = 'Не удалось загрузить настройки оформления.'; })
      .finally(() => { loading = undefined; });
    return loading;
  }

  function setAppearance(patch: Partial<Appearance>) {
    if (!ready.value) return;
    const next = validateAppearance({ ...appearance.value, ...patch });
    if (keys.every(key => next[key] === appearance.value[key])) return writes;

    const current = ++revision;
    appearance.value = next;
    saving.value = true;
    error.value = '';
    writes = writes.then(async () => {
      // Rapid inputs update the preview immediately. Only persist the newest queued snapshot.
      if (current !== revision) return;
      try {
        saved = await getDesktopApi().setAppearance(next);
        if (current === revision) appearance.value = saved;
      } catch {
        if (current === revision) {
          appearance.value = saved;
          error.value = 'Не удалось сохранить оформление. Повторите изменение.';
        }
      } finally {
        if (current === revision) saving.value = false;
      }
    });
    return writes;
  }

  function resetAppearance() {
    return setAppearance(DEFAULT_APPEARANCE);
  }

  return { appearance, customized, ready, saving, error, load, setAppearance, resetAppearance };
});
