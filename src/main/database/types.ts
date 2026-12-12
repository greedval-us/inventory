import type { DatabaseSync } from 'node:sqlite';

export interface DatabaseHandle {
  readonly filePath: string | null;
  open(): DatabaseSync;
}

export interface DatabaseTransfer {
  prepare(selected: DatabaseHandle): (() => void) | undefined;
  rollback?: (() => void) | undefined;
}

export interface SwitchOptions {
  stage?: (selected: DatabaseHandle) => Promise<DatabaseTransfer | undefined> | undefined;
  prepare?: DatabaseTransfer['prepare'];
}
