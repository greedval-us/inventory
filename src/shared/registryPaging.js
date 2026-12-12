export const DEFAULT_PAGE_SIZE = 50;
export const GROUP_SCROLL_PAGE_SIZE = 3;
export const MAX_PAGE_SIZE = 500;

/**
 * @param {number} total
 * @param {number} limit
 */
export function lastPageOffset(total, limit) {
  return Math.floor(Math.max(0, total - 1) / limit) * limit;
}
