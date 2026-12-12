import type { Attachment, ColumnSort, TableField, TableSchema, Values } from '../../shared/catalogTypes';
import type { CatalogApi, FileOwner } from '../../shared/inventoryApi';

export type CatalogInput<K extends keyof CatalogApi> = NonNullable<Parameters<CatalogApi[K]>[0]>;
// SQLite represents checkboxes as integers until readRecord builds the UI values.
export type StoredRow = { id: number } & Record<string, string | number | Attachment[] | null>;
export type Projection = Pick<TableSchema, 'id' | 'fields'>;
export type GetFileCopies = () => ReadonlyMap<string, string>;
export type ResolveStaged = (id: string, owner: FileOwner) => Attachment | null;
export type ImportRequest = { tableId: number; fields: TableField[]; rows: Values[] };
export interface RecordOptions {
  allowed: ReadonlySet<string>;
  id?: number | null;
  previous?: Values;
  resolveStaged?: ResolveStaged | undefined;
}
export interface PageOptions {
  sort?: ColumnSort | null;
  fields?: TableField[];
  limit?: number;
  offset?: number;
  total?: number;
}
