import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const storageKey = 'inventory-sidebar-width';
const minWidth = 160;
const maxWidth = 420;
const minWorkspaceWidth = 500;
const autoWidth = { min: 178, max: 214, viewportShare: 0.18 };

function readPreference() {
  try {
    const value = Number(localStorage.getItem(storageKey));
    if (Number.isInteger(value) && value >= minWidth && value <= maxWidth) return value;
  } catch {
    // The sidebar can still be resized when profile storage is unavailable.
  }
  return undefined;
}

export function useSidebarWidth(compact: MediaQueryList, onResize: (active: boolean) => void) {
  const preferred = ref(readPreference());
  const preview = ref<number>();
  const viewport = ref(window.innerWidth);
  const limit = computed(() => Math.max(minWidth, Math.min(maxWidth, viewport.value - minWorkspaceWidth)));
  const defaultWidth = computed(() => Math.max(autoWidth.min, Math.min(autoWidth.max, Math.round(viewport.value * autoWidth.viewportShare))));
  const width = computed(() => Math.min(preview.value ?? preferred.value ?? defaultWidth.value, limit.value));
  let drag: { handle: HTMLElement; id: number; x: number; width: number } | undefined;

  function bound(value: number) {
    return Math.max(minWidth, Math.min(limit.value, Math.round(value)));
  }
  function save(value: number) {
    preferred.value = value;
    try {
      localStorage.setItem(storageKey, String(value));
    } catch {
      // Keep using the in-memory preference for this session.
    }
  }
  function startResize(event: PointerEvent) {
    if (drag || !event.isPrimary || event.button !== 0) return;
    const handle = event.currentTarget;
    if (!(handle instanceof HTMLElement)) return;
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    drag = { handle, id: event.pointerId, x: event.clientX, width: width.value };
    onResize(true);
  }
  function moveResize(event: PointerEvent) {
    if (drag && event.pointerId === drag.id) preview.value = bound(drag.width + event.clientX - drag.x);
  }
  function cancelResize(event?: PointerEvent) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const { handle, id } = drag;
    drag = undefined;
    preview.value = undefined;
    onResize(false);
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
  }
  function finishResize(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    moveResize(event);
    if (width.value !== drag.width) save(width.value);
    cancelResize();
  }
  function resizeWithKeys(event: KeyboardEvent) {
    if (event.key === 'Escape' && drag) {
      cancelResize();
      event.preventDefault();
      return;
    }
    if (drag || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 8;
    const next = bound(width.value + (event.key === 'ArrowRight' ? step : -step));
    if (next !== width.value) save(next);
  }
  function updateViewport() {
    viewport.value = window.innerWidth;
    if (compact.matches) cancelResize();
  }
  onMounted(() => window.addEventListener('resize', updateViewport));
  onBeforeUnmount(() => {
    window.removeEventListener('resize', updateViewport);
    cancelResize();
  });

  return { width, minWidth, limit, startResize, moveResize, finishResize, cancelResize, resizeWithKeys };
}
