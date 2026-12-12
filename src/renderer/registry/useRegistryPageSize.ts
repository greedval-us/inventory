import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type TemplateRef } from 'vue';
import { GROUP_SCROLL_PAGE_SIZE, MAX_PAGE_SIZE } from '../../shared/registryPaging.js';
import type { useRegistryStore } from '../stores/registryStore';

interface SectionPage { id: number; total: number; offset: number }

function measurePage(area: HTMLElement, cards: HTMLElement[], sections: SectionPage[], maxSize: number) {
  const lastCard = cards[cards.length - 1];
  const bottom = lastCard.getBoundingClientRect().bottom - area.getBoundingClientRect().top + area.scrollTop;
  // Everything except the bodies and pagers stays in place, including notices and horizontal scrollbars.
  let available = area.clientHeight - parseFloat(getComputedStyle(area).paddingBottom) - bottom;
  const tables = cards.map((card, index) => {
    const body = card.querySelector('tbody')!;
    const pager = card.querySelector<HTMLElement>('.grid-pagination');
    const pagerHeight = pager?.getBoundingClientRect().height ?? 32;
    available += body.getBoundingClientRect().height + (pager ? pagerHeight : 0);
    return { body, ...sections[index], pagerHeight };
  });

  // A single unusually long value can exceed the entire page. Its full text is available in the editor.
  if (tables.length === 1) {
    const { body, total, pagerHeight } = tables[0];
    const cell = body.querySelector('td[data-kind]');
    if (cell) {
      const style = getComputedStyle(cell);
      const inset = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
      const room = available - inset - (total > 1 ? pagerHeight : 0);
      const lines = Math.max(1, Math.floor(room / parseFloat(style.lineHeight)));
      area.style.setProperty('--record-preview-lines', String(lines));
    }
  } else {
    area.style.removeProperty('--record-preview-lines');
    // Even the section headings and gaps already fill the viewport.
    if (available <= 0) return 0;
  }

  const pages = tables.map(({ body, total, offset, pagerHeight }) => {
    const top = body.getBoundingClientRect().top;
    const heights = Array.from(body.rows, row => row.getBoundingClientRect().bottom - top);
    return { heights, total, offset, pagerHeight };
  });
  for (let size = maxSize; size >= 1; size--) {
    let required = 0;
    for (const { heights, total, offset, pagerHeight } of pages) {
      const count = Math.max(1, Math.min(total - offset, size));
      // Only extrapolate when growing into records that haven't been loaded yet.
      required += count <= heights.length ? heights[count - 1] : heights[heights.length - 1] * count / heights.length;
      if (offset > 0 || total > size) required += pagerHeight;
    }
    if (required <= available) return size;
  }
  return 0;
}

export function useRegistryPageSize(store: ReturnType<typeof useRegistryStore>, resultsArea: TemplateRef<HTMLElement>) {
  const pageSections = ref(false);
  const sections = computed<SectionPage[]>(() => store.tableId == null
    ? store.visibleSections.map(({ table, total, offset }) => ({ id: table.id, total, offset }))
    : [{ id: store.tableId, total: store.total, offset: store.offset }]);
  let observer: ResizeObserver;
  let observedResults: Element | null = null;
  let lastLayout = '';
  let lastOffsets = new Map<number, number>();
  let measuredTables: typeof store.tables | undefined;
  let measuredWidths: typeof store.columnWidths | undefined;
  let scheduled = false;
  let resizing = false;
  let newRecords = false;

  function scheduleMeasure() {
    if (!scheduled && resultsArea.value) {
      scheduled = true;
      nextTick(measure);
    }
  }

  function measure() {
    scheduled = false;
    const area = resultsArea.value;
    if (!area || resizing || !store.ready || store.loading || store.error) return;
    const results = area.querySelector('.section-results, .registry-card');
    if (results !== observedResults) {
      if (observedResults) observer.unobserve(observedResults);
      if (results) observer.observe(results);
      observedResults = results;
    }
    if (!results) return;
    const layout = JSON.stringify([area.offsetWidth, area.offsetHeight, sections.value.map(({ id, total }) => [id, total]), store.tableId, store.collectionId,
      store.query, store.field, store.hiddenMatchCount, getComputedStyle(area).font]);
    const changed = layout !== lastLayout || measuredTables !== store.tables || measuredWidths !== store.columnWidths;
    lastLayout = layout;
    measuredTables = store.tables;
    measuredWidths = store.columnWidths;
    if (changed) store.clearPageHistory();
    if (changed && pageSections.value) {
      // Check whether the whole collection fits again at the new size or with the new filter.
      pageSections.value = false;
      lastOffsets.clear();
      scheduleMeasure();
      return;
    }
    const cards = Array.from(area.querySelectorAll<HTMLElement>('.registry-card'));
    const displayed = pageSections.value ? sections.value.filter(({ id }) => id === Number(cards[0]?.dataset.sectionId)) : sections.value;
    if (!cards.length || cards.length !== displayed.length) return;
    const switched = displayed.length !== lastOffsets.size || displayed.some(({ id }) => !lastOffsets.has(id));
    const back = displayed.some(({ id, offset }) => offset < (lastOffsets.get(id) ?? offset));
    // Going back restores a measured page. After a speculative expansion, only shrink to the rows that really fit.
    const canGrow = changed || switched || (newRecords && !back);
    const remaining = displayed.reduce((max, { total, offset }) => Math.max(max, total - offset), 1);
    const maxSize = Math.min(remaining, canGrow ? MAX_PAGE_SIZE : store.pageSize);
    newRecords = false;
    lastOffsets = new Map(displayed.map(({ id, offset }) => [id, offset]));
    const size = measurePage(area, cards, displayed, maxSize);
    if (!size && cards.length > 1 && store.collectionId !== null) {
      pageSections.value = true;
      scheduleMeasure();
      return;
    }
    // The overview keeps all matching sections in a single scrollable list.
    const fallback = cards.length > 1 ? GROUP_SCROLL_PAGE_SIZE : 1;
    const reload = store.setPageSize(size || fallback);
    if (reload) {
      resizing = true;
      reload.finally(() => { resizing = false; scheduleMeasure(); });
    }
  }

  watch([sections, () => store.rows], () => {
    if (!resizing) newRecords = true;
    scheduleMeasure();
  }, { flush: 'post' });
  watch([() => store.tables, () => store.columnWidths, () => store.loading,
    () => store.ready, () => store.hiddenMatchCount], scheduleMeasure, { flush: 'post' });
  onMounted(() => {
    observer = new ResizeObserver(scheduleMeasure);
    observer.observe(resultsArea.value!, { box: 'border-box' });
    document.fonts.addEventListener('loadingdone', scheduleMeasure);
    scheduleMeasure();
  });
  onBeforeUnmount(() => {
    observer.disconnect();
    document.fonts.removeEventListener('loadingdone', scheduleMeasure);
  });
  return { pageSections, scheduleMeasure };
}
