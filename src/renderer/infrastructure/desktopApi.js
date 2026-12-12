// @ts-check
/** @returns {import('../../shared/inventoryApi').InventoryApi} */
export function getDesktopApi() {
  if (!window.inventory) {
    throw new Error('Связь с приложением недоступна.');
  }
  return window.inventory;
}
