/**
 * @template T
 * @param {T[]} heap
 * @param {number} parent
 * @param {(left: T, right: T) => number} compare
 */
function siftDown(heap, parent, compare) {
  const value = heap[parent];
  if (value === undefined) return;
  while (parent * 2 + 1 < heap.length) {
    let child = parent * 2 + 1;
    let next = heap[child];
    if (next === undefined) break;
    const right = heap[child + 1];
    if (right !== undefined && compare(right, next) > 0) {
      child++;
      next = right;
    }
    if (compare(value, next) >= 0) break;
    heap[parent] = next;
    parent = child;
  }
  heap[parent] = value;
}

/**
 * @template T
 * @param {Iterable<T>} items
 * @param {(left: T, right: T) => number} compare
 * @param {{ offset?: number, limit?: number, total?: number }} [options]
 * @returns {T[]}
 */
export function sortedPage(items, compare, options = {}) {
  const { offset = 0, limit = -1, total } = options;
  if (limit < 0) return Array.from(items).sort(compare);
  if (!limit || (total !== undefined && offset >= total)) return [];
  // Retain the shorter end when the caller already counted matches in the same snapshot.
  const fromEnd = total !== undefined && total - offset < offset + limit;
  const capacity = fromEnd ? total - offset : offset + limit;
  // Maintaining a large heap and sorting it costs more than a single native sort.
  if (total !== undefined && capacity > total / 4) {
    return Array.from(items).sort(compare).slice(offset, offset + limit);
  }
  /** @type {typeof compare} */
  const order = fromEnd ? (a, b) => compare(b, a) : compare;
  /** @type {T[]} */
  const heap = [];
  for (const item of items) {
    if (heap.length < capacity) {
      heap.push(item);
      if (heap.length === capacity) {
        for (let parent = Math.floor(heap.length / 2) - 1; parent >= 0; parent--) siftDown(heap, parent, order);
      }
    } else if (heap[0] !== undefined && order(item, heap[0]) < 0) {
      heap[0] = item;
      siftDown(heap, 0, order);
    }
  }
  const start = fromEnd ? 0 : offset;
  return heap.sort(compare).slice(start, start + limit);
}
