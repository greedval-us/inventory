import type { Attachment, AttachmentKind, RegistryRow } from '../../shared/catalogTypes';
import type { FileOwner, FileRequest } from '../../shared/inventoryApi';
import type { ResolveStaged } from '../catalog/types';
import type { Readable } from 'node:stream';

export interface StorageState {
  id: string;
  databasePath: string;
  parent: string | null;
}

export type AttachmentDraft = Attachment & FileOwner & { state: StorageState };

export interface AttachmentDrafts {
  resolve: ResolveStaged;
  discard(ids: string[]): void;
  saved(record: Pick<RegistryRow, 'values'>): void;
  add(files: readonly AttachmentDraft[]): void;
  get(id: string): AttachmentDraft | undefined;
  all(): AttachmentDraft[];
  unchanged(files: readonly AttachmentDraft[]): boolean;
  clear(): void;
}

export interface CleanupCatalog {
  listRemovedAttachments(): { id: string; storage: string | null }[];
  forgetRemovedAttachments(ids: string[]): void;
}

export interface AttachmentCatalog extends CleanupCatalog {
  listAttachments(): Attachment[];
  getAttachment(id: string): Attachment;
  getImageAttachment(owner: FileRequest): Attachment;
  getFileField(owner: Pick<FileOwner, 'tableId' | 'fieldKey'>): { fileKind: AttachmentKind };
}

export type PhotoSource = { path: string; size: number };
export type PhotoStream = { mime: string; length: number; data: Readable };
