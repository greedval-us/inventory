import type {
  Attachment, Collection, CollectionMove, ColumnSort, ExcelImportBook, ExcelImportReport, FieldDefinition,
  RecordGroup, RegistryRow, SectionMove, TableField, TableSchema, Values,
} from './catalogTypes';
import type { THEME_LABELS, validateAppearance } from './settings.js';
import type { CHANNELS } from './channels.js';

export interface AppInfo { name: string; version: string; databasePath: string | null }
export type Theme = keyof typeof THEME_LABELS;
export type Appearance = ReturnType<typeof validateAppearance>;
export type Folder = { folder: string; custom: boolean };
export type FileOwner = { tableId: number; recordId: number | null; fieldKey: string };
export type FileRequest = FileOwner & { id: string };
export type RecordId = Pick<RegistryRow, 'tableId' | 'id'>;
export type TableInput = Pick<TableSchema, 'name'> & Partial<Pick<TableSchema, 'description' | 'collectionId'>> & { fields: FieldDefinition[] };
export type Sorts = Record<number, ColumnSort>;
export type Filter = { query?: string; field?: string | null; limit?: number; collectionId?: number | null };

export interface CatalogApi {
  listTables(): Promise<TableSchema[]>;
  listTableSorts(): Promise<Sorts>;
  setTableSort(input: { tableId: number; sort: ColumnSort | null }): Promise<ColumnSort | null>;
  listColumnWidths(): Promise<Record<number, Record<string, number>>>;
  setColumnWidth(input: { tableId: number; fieldKey: string; width: number }): Promise<number>;
  createTable(input: TableInput): Promise<TableSchema>;
  copyTableStructure(input: Omit<TableInput, 'fields'> & { sourceId: number; includeRecords?: boolean }): Promise<TableSchema>;
  updateTable(input: Partial<TableInput> & { id: number; expectedFields?: TableField[] }): Promise<TableSchema>;
  previewFieldOptions(input: { tableId: number; fieldKey: string }): Promise<{ options: string[]; total: number }>;
  moveTable(input: SectionMove): Promise<TableSchema>;
  deleteTable(input: { id: number }): Promise<{ id: number }>;
  listCollections(): Promise<Collection[]>;
  saveCollection(input: { id?: number; name: string; tableIds: number[] }): Promise<Collection>;
  moveCollection(input: CollectionMove): Promise<Collection>;
  deleteCollection(input: { id: number }): Promise<{ id: number }>;
  searchRecords(input?: Filter & { offset?: number } & (
    { tableId: number; sort?: ColumnSort | null } | { tableId?: null; sort?: null }
  )): Promise<{ rows: RegistryRow[]; total: number }>;
  searchRecordGroups(input?: Filter & {
    tableIds?: number[]; offsets?: Record<number, number>; sorts?: Sorts;
  }): Promise<RecordGroup[]>;
  saveRecord(input: { tableId: number; id?: number; values: Values }): Promise<RegistryRow>;
  copyRecord(input: RecordId): Promise<RecordId>;
  deleteRecord(input: RecordId): Promise<RecordId>;
}

export type ExportSelection = (
  | { tableId: number; collectionId: null }
  | { tableId: null; collectionId: number | null }
) & {
  query: string; field: string;
  sections: { tableId: number; fieldKeys: string[] }[];
};
interface ExcelApi {
  exportExcel(input: ExportSelection): Promise<{ filePath: string; sheetCount: number; rowCount: number } | null>;
  openExcelImport(input: { tableId: number }): Promise<ExcelImportBook | null>;
  checkExcelImport(input: { token: string; sheetName: string; hasHeader: boolean }): Promise<ExcelImportReport>;
  applyExcelImport(input: { token: string; revision: string }): Promise<{ added: number }>;
  closeExcelImport(input: { token: string }): Promise<void>;
}

interface AttachmentApi {
  pickAttachments(input: FileOwner): Promise<Attachment[]>;
  discardAttachments(input: { ids: string[] }): Promise<void>;
  previewAttachment(input: FileRequest): Promise<string>;
  saveAttachmentAs(input: FileRequest): Promise<string | null>;
  getAttachmentFolder(): Promise<Folder>;
  chooseAttachmentFolder(): Promise<Folder | null>;
  resetAttachmentFolder(): Promise<Folder>;
}

export interface InventoryApi extends CatalogApi, ExcelApi, AttachmentApi {
  getInfo(): Promise<AppInfo>;
  openDatabase(): Promise<AppInfo | null>;
  createDatabase(): Promise<AppInfo | null>;
  relocateDatabase(): Promise<AppInfo | null>;
  getTheme(): Promise<Theme>;
  setTheme(theme: Theme): Promise<Theme>;
  getAppearance(): Promise<Appearance>;
  setAppearance(appearance: Appearance): Promise<Appearance>;
}

// Channel constants follow the method names, e.g. SEARCH_RECORDS -> searchRecords.
type Operation<Name extends string> = Name extends `${infer First}_${infer Rest}`
  ? `${Lowercase<First>}${Capitalize<Operation<Rest>>}`
  : Lowercase<Name>;
type Channels = typeof CHANNELS;
export type ChannelApi = {
  [K in keyof Channels as Channels[K]]: InventoryApi[Operation<K>];
};
export type CatalogChannels = {
  [K in keyof Channels as Operation<K> extends keyof CatalogApi ? Operation<K> : never]: Channels[K];
};
export type Invoke = <C extends keyof ChannelApi>(
  channel: C, ...args: Parameters<ChannelApi[NoInfer<C>]>
) => Promise<Awaited<ReturnType<ChannelApi[C]>>>;
