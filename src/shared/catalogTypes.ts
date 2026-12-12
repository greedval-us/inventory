import type { FIELD_TYPE_LABELS } from './catalogFields.js';
import type { ATTACHMENT_KINDS } from './attachmentKinds.js';

export type FieldType = keyof typeof FIELD_TYPE_LABELS;
export type AttachmentKind = typeof ATTACHMENT_KINDS[number]['value'];
export interface Attachment { id: string; name: string; size: number }
export type Cell = string | number | boolean | Attachment[] | null;
export type Values = Record<string, Cell>;
interface FieldDetails {
  label: string;
  required?: boolean;
  hint?: string;
}
type ScalarField = { type: Exclude<FieldType, 'files' | 'select'>; options?: never; fileKind?: never };
type FileField = { type: 'files'; fileKind: AttachmentKind; options?: never };
type SelectField = { type: 'select'; options: string[]; fileKind?: never };
export type TableField = FieldDetails & { key: string } & (ScalarField | FileField | SelectField);
export type FieldDefinition = FieldDetails & { key?: string } & (
  | ScalarField
  | { type: 'files'; fileKind?: AttachmentKind }
  | (SelectField & { optionSources?: (string | null)[] })
);
export interface Collection { id: number; name: string }
export interface RelativePosition { anchorId: number; placement: 'before' | 'after' }
export type CollectionMove = { id: number } & RelativePosition;
export type SectionMove = { id: number; collectionId: number | null } & (RelativePosition | { anchorId?: never; placement?: never });
export interface TableSchema {
  id: number;
  name: string;
  description: string;
  collectionId: number | null;
  fields: TableField[];
}
export interface RegistryRow { id: number; tableId: number; values: Values }
export interface RecordGroup { tableId: number; rows: RegistryRow[]; total: number; offset: number }
export interface ColumnSort { key: string; direction: 'asc' | 'desc' }
export interface ExcelImportBook {
  token: string;
  fileName: string;
  sheetNames: string[];
  fields: Pick<TableField, 'key' | 'label'>[];
}
export interface ExcelImportReport {
  revision: string;
  rowCount: number;
  issueCount: number;
  issues: { cell: string; field: string; message: string }[];
  preview: string[][];
  sourceHeaders: string[];
}
