function siftDown(heap, parent, compare) {
  const value = heap[parent];
  while (parent * 2 + 1 < heap.length) {
    let child = parent * 2 + 1;
    if (child + 1 < heap.length && compare(heap[child + 1], heap[child]) > 0) child++;
    if (compare(value, heap[child]) >= 0) break;
    heap[parent] = heap[child];
    parent = child;
  }
  heap[parent] = value;
}

export function sortedPage(items, compare, { offset = 0, limit = -1, total } = {}) {
  if (limit < 0) return Array.from(items).sort(compare);
  if (!limit || (total !== undefined && offset >= total)) return [];
  // Retain the shorter end when the caller already counted matches in the same snapshot.
  const fromEnd = total !== undefined && total - offset < offset + limit;
  const capacity = fromEnd ? total - offset : offset + limit;
  // Maintaining a large heap and sorting it costs more than a single native sort.
  if (total !== undefined && capacity > total / 4) {
    return Array.from(items).sort(compare).slice(offset, offset + limit);
  }
  const order = fromEnd ? (a, b) => compare(b, a) : compare;
  const heap = [];
  for (const item of items) {
    if (heap.length < capacity) {
      heap.push(item);
      if (heap.length === capacity) {
        for (let parent = Math.floor(heap.length / 2) - 1; parent >= 0; parent--) siftDown(heap, parent, order);
      }
    } else if (order(item, heap[0]) < 0) {
      heap[0] = item;
      siftDown(heap, 0, order);
    }
  }
  const start = fromEnd ? 0 : offset;
  return heap.sort(compare).slice(start, start + limit);
}
