import type { BrowserWindow, Dialog, IpcMain } from 'electron';
import type { CatalogChannels, ChannelApi, InventoryApi } from '../../shared/inventoryApi';
import type { createApplicationServices } from '../createApplicationServices.js';

export interface DialogContext {
  dialog: Pick<Dialog, 'showSaveDialog' | 'showOpenDialog'>;
  getWindow(): BrowserWindow | null;
  services: ReturnType<typeof createApplicationServices>;
}

export interface IpcContext extends DialogContext {
  ipcMain: Pick<IpcMain, 'handle'>;
  rendererUrl: string;
  photos: { preview: InventoryApi['previewAttachment'] };
}

export type ChannelHandler<C extends keyof ChannelApi> = (
  ...args: Parameters<ChannelApi[C]>
) => ReturnType<ChannelApi[C]> | Awaited<ReturnType<ChannelApi[C]>>;

export type CatalogHandlers = {
  [K in keyof CatalogChannels]: ChannelHandler<CatalogChannels[K]>;
};
