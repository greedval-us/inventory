import type { Attachment, RegistryRow, TableSchema } from '../../../src/shared/catalogTypes';
import type { CatalogHandlers, DialogContext } from '../../../src/main/ipc/types';
import type { DatabaseHandle, DatabaseTransfer } from '../../../src/main/database/types';
import type { createCatalog } from '../../../src/main/catalog/createCatalog.js';
import type { iterateOrderedRows } from '../../../src/main/catalog/recordPages.js';
import type { storedRows } from '../../../src/main/catalog/storedRows.js';
import type { stageRelocation } from '../../../src/main/attachments/storageLocation.js';

declare const services: DialogContext['services'];
declare const catalog: ReturnType<typeof createCatalog>;
declare const database: DatabaseHandle;
declare const stage: typeof stageRelocation;
declare const rows: ReturnType<typeof iterateOrderedRows>;
declare const raw: ReturnType<typeof storedRows>;

// Exercise the actual service signatures, including the transaction and cleanup wrappers.
export const handlers: CatalogHandlers = services.catalog;
export const table: TableSchema = catalog.getTable(1);
export const record: RegistryRow = services.catalog.saveRecord({ tableId: 1, values: { f_1: true } });
export const files: Attachment[] = catalog.listAttachments();
export const transfer: Promise<DatabaseTransfer> = stage(database, 'folder');
const item = rows.next();
if (!item.done) item.value.id satisfies number;
// @ts-expect-error Reading the id requires checking whether the stream is exhausted.
item.value.id;
// @ts-expect-error Rows are read only, the generator does not accept values.
rows.next(1);
for (const row of raw) {
  // @ts-expect-error A checkbox is stored as an integer until the record is decoded.
  row.f_1 = true;
}
// @ts-expect-error The optional copy may be missing when opening a manual backup.
export const optionalTransfer: Promise<DatabaseTransfer> = stage(database, 'folder', true);
// @ts-expect-error The synchronous transaction must keep the input type of the wrapped query.
catalog.searchRecords({ tableId: '1' });
// @ts-expect-error Each offset is a number, even for a dynamically selected section.
catalog.searchRecordGroups({ offsets: { 1: 'first' } });
// @ts-expect-error File IDs in the attachment catalog are strings.
catalog.getAttachment(42);
// @ts-expect-error The SQL decoder returns a section, not an arbitrary database row.
catalog.getTable(1).collection_id;
// @ts-expect-error A plain object is not a valid cell.
services.catalog.saveRecord({ tableId: 1, values: { f_1: { id: 'bad' } } });
// @ts-expect-error A paged result has no top-level array operations.
services.catalog.searchRecords().map(() => true);
// @ts-expect-error Input must include the source field definitions as well as import rows.
catalog.importRecords({ tableId: 1, rows: [] });
// @ts-expect-error Draft metadata needs a field and a record owner.
services.attachments.stage({ tableId: 1 }, ['picture.png']);
// @ts-expect-error Copying a record can perform asynchronous file I/O.
services.catalog.copyRecord({ id: 1, tableId: 1 }).id;
