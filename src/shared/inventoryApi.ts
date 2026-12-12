import type {
  Attachment, Collection, CollectionMove, ColumnSort, ExcelImportBook, ExcelImportReport,
  RecordGroup, RegistryRow, SectionMove, TableField, TableSchema, Values,
} from './catalogTypes';
import type { THEME_LABELS, validateAppearance } from './settings.js';

export interface AppInfo { name: string; version: string; databasePath: string | null }
type Theme = keyof typeof THEME_LABELS;
type Appearance = ReturnType<typeof validateAppearance>;
type Folder = { folder: string; custom: boolean };
type FileOwner = { tableId: number; recordId: number | null; fieldKey: string };
type FileRequest = FileOwner & { id: string };
type RecordId = Pick<RegistryRow, 'tableId' | 'id'>;
type FieldDefinition = Omit<TableField, 'key'> & { key?: string; optionSources?: (string | null)[] };
type TableInput = Pick<TableSchema, 'name' | 'description' | 'collectionId'> & { fields: FieldDefinition[] };
type Sorts = Record<number, ColumnSort>;
type Filter = { query: string; field: string | null; limit: number };

interface CatalogApi {
  listTables(): Promise<TableSchema[]>;
  listTableSorts(): Promise<Sorts>;
  setTableSort(input: { tableId: number; sort: ColumnSort | null }): Promise<ColumnSort | null>;
  listColumnWidths(): Promise<Record<number, Record<string, number>>>;
  setColumnWidth(input: { tableId: number; fieldKey: string; width: number }): Promise<number>;
  createTable(input: TableInput): Promise<TableSchema>;
  copyTableStructure(input: { sourceId: number; name: string; collectionId: number | null; includeRecords: boolean }): Promise<TableSchema>;
  updateTable(input: Partial<TableInput> & { id: number; expectedFields?: TableField[] }): Promise<TableSchema>;
  previewFieldOptions(input: { tableId: number; fieldKey: string }): Promise<{ options: string[]; total: number }>;
  moveTable(input: SectionMove): Promise<TableSchema>;
  deleteTable(input: { id: number }): Promise<{ id: number }>;
  listCollections(): Promise<Collection[]>;
  saveCollection(input: { id?: number; name: string; tableIds: number[] }): Promise<Collection>;
  moveCollection(input: CollectionMove): Promise<Collection>;
  deleteCollection(input: { id: number }): Promise<{ id: number }>;
  searchRecords(input: Filter & {
    tableId: number; offset: number; sort: ColumnSort | null;
  }): Promise<{ rows: RegistryRow[]; total: number }>;
  searchRecordGroups(input: Filter & {
    collectionId: number | null; tableIds?: number[]; offsets: Record<number, number>; sorts: Sorts;
  }): Promise<RecordGroup[]>;
  saveRecord(input: { tableId: number; id?: number; values: Values }): Promise<RegistryRow>;
  copyRecord(input: RecordId): Promise<RecordId>;
  deleteRecord(input: RecordId): Promise<RecordId>;
}

interface ExcelApi {
  exportExcel(input: {
    tableId: number | null; collectionId: number | null; query: string; field: string;
    sections: { tableId: number; fieldKeys: string[] }[];
  }): Promise<{ filePath: string; sheetCount: number; rowCount: number } | null>;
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
