import type { InventoryApi } from '../../shared/inventoryApi';

declare global {
  interface Window {
    readonly inventory?: InventoryApi;
  }
}
