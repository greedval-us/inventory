import { getDesktopApi } from '../../src/renderer/infrastructure/desktopApi.js';
import type { createBridge } from '../../src/shared/bridge.js';
import type { CATALOG_CHANNELS } from '../../src/shared/channels.js';

// The catalog part of the bridge is generated with Object.fromEntries at runtime.
type Exposed = keyof ReturnType<typeof createBridge> | keyof typeof CATALOG_CHANNELS;
type Declared = keyof ReturnType<typeof getDesktopApi>;
type MustBeEmpty<T extends never> = T;
export type CheckApi = MustBeEmpty<Exclude<Exposed, Declared> | Exclude<Declared, Exposed>>;

// These checks must also fail if the IPC boundary becomes untyped again.
const api = getDesktopApi();
// @ts-expect-error The renderer cannot supply a database path.
api.openDatabase('other.sqlite');
// @ts-expect-error Record IDs must be numbers.
api.deleteRecord({ tableId: 1, id: '123' });
api.listTables().then(tables => {
  // @ts-expect-error A list of tables is not a page of records.
  return tables.rows;
});
