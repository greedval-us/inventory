import { computed, shallowRef } from 'vue';
import type { Collection, CollectionMove, SectionMove, TableSchema } from '../registry/catalog';

const sectionFormat = 'application/x-inventory-section';
const collectionFormat = 'application/x-inventory-collection';
export type DropRegion = TableSchema | number | null | 'delete';
type Drop =
  | { kind: 'collection'; move: CollectionMove }
  | { kind: 'section'; move: SectionMove }
  | { kind: 'delete'; table: TableSchema };

function positionAt(event: DragEvent, row: Element) {
  const bounds = row.getBoundingClientRect();
  return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
}

export function useSectionDrag() {
  const dragged = shallowRef<TableSchema | Collection | null>(null);
  const draggedSection = computed(() => dragged.value && 'collectionId' in dragged.value ? dragged.value : null);
  const hovered = shallowRef<Drop | null>(null);
  let hoveredRegion: EventTarget | null = null;

  function start(event: DragEvent, item: TableSchema | Collection) {
    const transfer = event.dataTransfer;
    if (!transfer) return;
    transfer.clearData();
    transfer.setData('collectionId' in item ? sectionFormat : collectionFormat, String(item.id));
    transfer.effectAllowed = 'move';
    dragged.value = item;
  }

  function finish() {
    dragged.value = null;
    hovered.value = null;
    hoveredRegion = null;
  }

  function destination(event: DragEvent, target: DropRegion): Drop | null {
    const item = dragged.value;
    const section = draggedSection.value;
    if (!item || !event.dataTransfer?.types.includes(section ? sectionFormat : collectionFormat)) return null;
    const region = event.currentTarget;
    if (!(region instanceof HTMLElement)) return null;
    if (!section) {
      if (typeof target !== 'number' || item.id === target) return null;
      const heading = region.querySelector('.collection-heading') ?? region;
      return { kind: 'collection', move: { id: item.id, anchorId: target, placement: positionAt(event, heading) } };
    }
    if (target === 'delete') return { kind: 'delete', table: section };
    if (target === null || typeof target === 'number') {
      if (section.collectionId === target) return null;
      return { kind: 'section', move: { id: section.id, collectionId: target } };
    }
    if (section.id === target.id) return null;
    return { kind: 'section', move: {
      id: section.id, collectionId: target.collectionId, anchorId: target.id, placement: positionAt(event, region),
    } };
  }

  function over(event: DragEvent, target: DropRegion) {
    const next = destination(event, target);
    if (!next || !event.dataTransfer) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    hovered.value = next;
    hoveredRegion = event.currentTarget;
  }

  function leave(event: DragEvent) {
    if (event.currentTarget !== hoveredRegion) return;
    const region = event.currentTarget;
    if (region instanceof Node && event.relatedTarget instanceof Node && region.contains(event.relatedTarget)) return;
    hovered.value = null;
    hoveredRegion = null;
  }

  function take(event: DragEvent, target: DropRegion) {
    const next = destination(event, target);
    if (!next || !event.dataTransfer || !dragged.value) return null;
    event.preventDefault();
    event.stopPropagation();
    const format = draggedSection.value ? sectionFormat : collectionFormat;
    const valid = event.dataTransfer.getData(format) === String(dragged.value.id);
    finish();
    return valid ? next : null;
  }

  function placementClass(kind: 'collection' | 'section', id: number) {
    const target = hovered.value;
    return target?.kind === kind && target.move.anchorId === id ? 'drop-' + target.move.placement : undefined;
  }

  function overGroup(id: number | null) {
    const target = hovered.value;
    return target?.kind === 'section' && target.move.anchorId === undefined && target.move.collectionId === id;
  }

  return { draggedSection, hovered, start, finish, over, leave, take, placementClass, overGroup };
}
