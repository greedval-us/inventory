import type { ChannelHandler, DialogContext } from '../../../src/main/ipc/types';
import type { CHANNELS } from '../../../src/shared/channels.js';

declare const services: DialogContext['services'];
export const readTheme: ChannelHandler<typeof CHANNELS.GET_THEME> = () => services.settings.getTheme();
export const create: ChannelHandler<typeof CHANNELS.CREATE_DATABASE> = () => services.createDatabase('sample.db');
// @ts-expect-error A database picker returns application info, not a path.
export const invalidPicker: ChannelHandler<typeof CHANNELS.OPEN_DATABASE> = async () => 'sample.db';
// @ts-expect-error A settings handler must return a known theme.
export const invalidTheme: ChannelHandler<typeof CHANNELS.GET_THEME> = () => 'unknown';
// @ts-expect-error Database selection accepts a pathname, not a record ID.
services.openDatabase(12);
// @ts-expect-error An asynchronous selection must be awaited before reading the new path.
services.relocateDatabase('folder').databasePath;
// @ts-expect-error A database backup must not return the result of a settings operation.
export const wrongOperation: ChannelHandler<typeof CHANNELS.RELOCATE_DATABASE> = readTheme;
services.catalog.withExportSheets({ tableId: null, collectionId: null, field: '', query: '', sections: [] }, async sheets => {
  // @ts-expect-error Streaming rows must be iterated, not indexed as a fully loaded array.
  return sheets[0]?.rows[0];
});
