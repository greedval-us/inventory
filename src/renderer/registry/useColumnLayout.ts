import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, type TemplateRef } from 'vue';
import { MIN_COLUMN_WIDTH } from '../../shared/columnWidths.js';
import type { TableSchema } from './catalog';

interface NaturalLayout { fields: Record<string, number>; actions: number; viewport: number }
interface Measurement { grid: HTMLTableElement; read: () => void }

// Switching one table at a time between fixed and automatic layout forces
// the whole overview to reflow between consecutive column measurements.
function measureTogether(items: Measurement[]) {
  for (const { grid } of items) grid.classList.add('measure-columns');
  try {
    for (const item of items) item.read();
  } finally {
    for (const { grid } of items) grid.classList.remove('measure-columns');
  }
}

const measurements = new WeakMap<Element, () => Measurement | undefined>();
const observer = new ResizeObserver(entries => {
  const changed: Measurement[] = [];
  for (const entry of entries) {
    const item = measurements.get(entry.target)?.();
    if (item) changed.push(item);
  }
  measureTogether(changed);
});

export function useColumnLayout(table: TemplateRef<HTMLTableElement>, section: () => TableSchema,
  saved: () => Record<string, number> | undefined) {
  const natural = shallowRef<NaturalLayout>();
  const draft = ref<{ key: string; width: number } | null>(null);
  const customized = computed(() => section().fields.some(field => saved()?.[field.key] !== undefined));
  let container: HTMLElement | null = null;

  function measurement(force = false): Measurement | undefined {
    const grid = table.value;
    const header = grid?.tHead?.rows[0];
    if (!grid || !header || !grid.parentElement || (!force && !customized.value)) return;
    const viewport = grid.parentElement.clientWidth;
    if (!force && viewport === natural.value?.viewport) return;
    const read = () => {
      const fields = Object.fromEntries(section().fields.map(({ key }, index) =>
        [key, header.cells[index].getBoundingClientRect().width]));
      natural.value = { fields, actions: header.cells[header.cells.length - 1].getBoundingClientRect().width, viewport };
    };
    return { grid, read };
  }

  function measure() {
    const item = measurement(true);
    if (item) measureTogether([item]);
  }

  function preview(key: string, width: number) {
    if (!customized.value && !draft.value) measure();
    draft.value = { key, width };
  }

  const layout = computed(() => {
    const base = natural.value;
    if (!base || (!draft.value && !customized.value)) return null;
    const fields = section().fields;
    const chosen = (key: string) => draft.value?.key === key ? draft.value.width : saved()?.[key];
    const widths = fields.map(({ key }) => chosen(key) ?? base.fields[key]);
    if (widths.some(width => width === undefined)) return null;
    let total = widths.reduce((sum, width) => sum + width, base.actions);
    // A trailing automatic column fills the available space. Explicit widths stay exact,
    // including in a section containing just one user-defined field.
    const last = widths.length - 1;
    if (chosen(fields[last].key) === undefined) {
      const extra = Math.max(MIN_COLUMN_WIDTH - widths[last], base.viewport - total);
      widths[last] += extra;
      total += extra;
    }
    return { widths, actions: base.actions, total };
  });

  watch([() => section().fields, customized], () => {
    if (customized.value) measure();
  }, { flush: 'post' });
  watch(() => section().id, () => { natural.value = undefined; draft.value = null; });
  onMounted(() => {
    container = table.value?.parentElement ?? null;
    if (!container) return;
    // Initially the columns already use the browser's automatic layout.
    measurement()?.read();
    measurements.set(container, measurement);
    observer.observe(container);
  });
  onBeforeUnmount(() => {
    if (!container) return;
    observer.unobserve(container);
    measurements.delete(container);
  });

  return { layout, preview, cancel: () => { draft.value = null; } };
}
