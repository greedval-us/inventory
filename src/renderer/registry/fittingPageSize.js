// @ts-check
/**
 * Each height is a row's bottom edge relative to the top of its table body, in pixels.
 * @param {{ heights: number[], total: number, offset: number, pagerHeight: number }[]} pages
 * @param {number} available Space shared by all table bodies and their pagers, in pixels.
 * @param {number} maxSize Maximum records per section.
 * @returns {number} Largest common page size that fits, or zero to use the layout fallback.
 */
export function fittingPageSize(pages, available, maxSize) {
  if (!pages.length || pages.some(page => !page.heights.length)) return 0;
  for (let size = maxSize; size >= 1; size--) {
    let required = 0;
    for (const { heights, total, offset, pagerHeight } of pages) {
      // An empty section still has a placeholder row.
      const count = Math.max(1, Math.min(total - offset, size));
      // Only extrapolate when growing into records that haven't been loaded yet.
      const height = heights[Math.min(count, heights.length) - 1];
      if (height === undefined) return 0;
      required += count <= heights.length ? height : height * count / heights.length;
      if (offset > 0 || total > size) required += pagerHeight;
    }
    if (required <= available) return size;
  }
  return 0;
}
