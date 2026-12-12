import { getDesktopApi } from '../../src/renderer/infrastructure/desktopApi.js';
import type { createBridge } from '../../src/shared/bridge.js';
import { CHANNELS } from '../../src/shared/channels.js';
import type { Invoke } from '../../src/shared/inventoryApi';
import type { FieldDefinition, TableField } from '../../src/shared/catalogTypes';
import type { useAppearanceStore } from '../../src/renderer/stores/appearanceStore';
import type { useThemeStore } from '../../src/renderer/stores/themeStore';

type Exposed = keyof ReturnType<typeof createBridge>;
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

declare const bridge: ReturnType<typeof createBridge>;
declare const invoke: Invoke;
declare const theme: ReturnType<typeof useThemeStore>;
declare const appearance: ReturnType<typeof useAppearanceStore>;

bridge.createTable({ name: 'Акты', fields: [{ label: 'Файл', type: 'files', fileKind: 'document' }] });
bridge.searchRecords();
invoke(CHANNELS.SEARCH_RECORDS, { tableId: 1 }).then(page => page.rows.map(row => row.id));
// @ts-expect-error Actual preload functions must not accept an arbitrary path.
bridge.openDatabase('example.db');
// @ts-expect-error Only the specified IPC channels are available.
invoke('inventory:unknown');
// @ts-expect-error A channel without parameters cannot receive a database path.
invoke(CHANNELS.CREATE_DATABASE, 'example.db');
// @ts-expect-error The result must match the channel.
invoke(CHANNELS.LIST_TABLES).then(tables => tables.total);
// @ts-expect-error A record requires values, not just its identity.
invoke(CHANNELS.SAVE_RECORD, { tableId: 1, id: 3 });
// @ts-expect-error Sorting by a field requires a table.
api.searchRecords({ sort: { key: 'f_1', direction: 'asc' } });
// @ts-expect-error A selection cannot name a section and a collection at the same time.
api.exportExcel({ tableId: 1, collectionId: 2, field: '', query: '', sections: [] });
// @ts-expect-error Pinia should reject an unsupported display mode.
theme.setTheme('sepia');
// @ts-expect-error The store only accepts fonts from the settings catalog.
appearance.setAppearance({ fontFamily: 'unknown' });
// @ts-expect-error Only the sizes offered in settings are valid.
appearance.setAppearance({ fontSize: 42 });
// @ts-expect-error A file field cannot be configured with an unknown attachment kind.
export const file: FieldDefinition = { label: 'Фото', type: 'files', fileKind: 'picture' };
// @ts-expect-error A stored select field must include its options.
export const list: TableField = { key: 'f_1', label: 'Цвет', type: 'select' };
// @ts-expect-error Choices belong only to select fields.
export const number: FieldDefinition = { label: 'Количество', type: 'number', options: ['0'] };
