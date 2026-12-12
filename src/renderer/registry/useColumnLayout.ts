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
      const columns = section().fields;
      const actions = header.cells[columns.length];
      if (!actions || header.cells.length !== columns.length + 1) return;
      const fields: Record<string, number> = {};
      for (const [index, field] of columns.entries()) {
        const cell = header.cells[index];
        if (!cell) return;
        fields[field.key] = cell.getBoundingClientRect().width;
      }
      natural.value = { fields, actions: actions.getBoundingClientRect().width, viewport };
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
    const widths: number[] = [];
    let total = base.actions;
    for (const { key } of fields) {
      const width = chosen(key) ?? base.fields[key];
      if (width === undefined) return null;
      widths.push(width);
      total += width;
    }
    // A trailing automatic column fills the available space. Explicit widths stay exact,
    // including in a section containing just one user-defined field.
    const last = fields.at(-1);
    const lastWidth = widths.at(-1);
    if (last && lastWidth !== undefined && chosen(last.key) === undefined) {
      const extra = Math.max(MIN_COLUMN_WIDTH - lastWidth, base.viewport - total);
      widths[widths.length - 1] = lastWidth + extra;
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
