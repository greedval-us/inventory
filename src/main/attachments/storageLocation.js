/** @import { AttachmentDraft, StorageState } from './types' */
/** @import { Attachment } from '../../shared/catalogTypes' */
/** @import { DatabaseHandle, DatabaseTransfer } from '../database/types' */
import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { CatalogError } from '../../shared/catalogError.js';
import { listAttachments } from '../catalog/attachments.js';
import { absolutePath, sameFile } from '../database/databaseFiles.js';
import { copyStore } from './fileTransfers.js';
import { findStore, folderOf, insideManagedFolder, newState, readState, writeState } from './storageFiles.js';

/** @param {DatabaseHandle} database */
export function storageDatabasePath(database) {
  if (!database.filePath) throw new CatalogError('Не удалось прочитать путь к базе.');
  return database.filePath;
}

/**
 * @param {StorageState} previous
 * @param {StorageState} next
 * @param {readonly Attachment[]} saved
 * @param {boolean} allowMissing
 */
async function snapshotSource(previous, next, saved, allowMissing) {
  const local = folderOf({ ...previous, parent: null }, next.databasePath);
  const source = await findStore(previous, [local, folderOf(previous)], saved, { checkOnCopy: !allowMissing });
  if (!source && !allowMissing) {
    throw new CatalogError('Папка вложений недоступна. Выберите папку с копией файлов в настройках.');
  }
  // An absolute custom path from another PC can be offline. Use the neighbouring backup instead.
  if (source === local && previous.parent && !sameFile(local, folderOf(previous))) next.parent = null;
  return source;
}

// Stage immutable blobs for either a relocation or a manually copied database. No write lock
// is held during file I/O. Verify the actual database again before committing the new namespace.
/**
 * @overload
 * @param {DatabaseHandle} database
 * @param {string} target
 * @param {false} [allowMissing]
 * @returns {Promise<DatabaseTransfer>}
 */
/**
 * @overload
 * @param {DatabaseHandle} database
 * @param {string} target
 * @param {true} allowMissing
 * @returns {Promise<DatabaseTransfer | undefined>}
 */
/**
 * @param {DatabaseHandle} database
 * @param {string} target
 * @param {boolean} [allowMissing]
 * @returns {Promise<DatabaseTransfer | undefined>}
 */
export async function stageRelocation(database, target, allowMissing = false) {
  const previous = readState(database);
  const saved = listAttachments(database.open());
  const next = previous && newState(target, previous.parent);
  /** @type {DatabaseTransfer['rollback']} */
  let rollback;
  if (saved.length) {
    if (!previous || !next) throw new CatalogError('Не заданы настройки папки вложений этой базы.');
    const source = await snapshotSource(previous, next, saved, allowMissing);
    if (!source) return; // Settings can reconnect a copied attachment folder.
    rollback = await copyStore(source, next, saved, []);
  }
  /** @param {DatabaseHandle} selected */
  function prepare(selected) {
    const db = selected.open();
    db.exec('BEGIN IMMEDIATE');
    try {
      if (readState(selected)?.id !== previous?.id || !sameAttachments(saved, listAttachments(db))) {
        throw new CatalogError('Вложения изменились во время копирования. Повторите перенос базы.');
      }
      if (next) writeState(selected, next);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return previous ? () => writeState(selected, previous) : undefined;
  }
  return { prepare, rollback };
}

// Opening a manually copied database also needs an independent attachment namespace.
/** @param {DatabaseHandle} selected */
export function prepareDatabase(selected) {
  const previous = readState(selected);
  if (!previous || sameFile(selected.filePath, previous.databasePath)) return;
  return stageRelocation(selected, storageDatabasePath(selected), true);
}

/** @param {DatabaseHandle} database @returns {StorageState} */
export function activeStorage(database, allowMissing = false) {
  let state = readState(database);
  if (!state) {
    writeState(database, newState(storageDatabasePath(database)), true);
    state = readState(database);
    if (!state) throw new CatalogError('Не заданы настройки папки вложений этой базы.');
  } else if (!allowMissing && !sameFile(state.databasePath, database.filePath)) {
    throw new CatalogError('Папка вложений недоступна. Выберите папку с копией файлов в настройках.');
  }
  return state;
}

/** @param {readonly Attachment[]} original @param {readonly Attachment[]} current */
function sameAttachments(original, current) {
  // Blob IDs are immutable. Moving attachments between rows does not change the bytes to copy.
  if (original.length !== current.length) return false;
  const wanted = new Set(original.map(file => file.id));
  return current.every(file => wanted.has(file.id));
}

/**
 * @param {DatabaseHandle} database
 * @param {string | null} path
 * @param {readonly AttachmentDraft[]} drafts
 * @param {() => boolean} draftsUnchanged
 */
export async function changeFolder(database, path, drafts, draftsUnchanged) {
  const state = readState(database) ?? activeStorage(database);
  let parent = path === null ? null : realpathSync.native(absolutePath(path));
  const selectedStore = parent && basename(parent).toLowerCase() === basename(folderOf(state)).toLowerCase() ? parent : null;
  if (selectedStore) parent = dirname(selectedStore);
  const db = database.open();
  const saved = listAttachments(db);
  const sameOwner = sameFile(state.databasePath, database.filePath);
  const sameLocation = parent === state.parent || sameFile(parent, state.parent) || sameFile(selectedStore, folderOf(state));
  const unchanged = sameOwner && sameLocation;
  if (unchanged && !saved.length) return null;
  if (parent && (!lstatSync(parent).isDirectory() || insideManagedFolder(parent))) {
    throw new CatalogError('Выберите обычную папку вне служебного каталога вложений.');
  }
  if (drafts.some(file => file.state.id !== state.id)) throw new CatalogError('Папка вложений уже изменилась. Закройте форму и повторите выбор.');
  const next = newState(storageDatabasePath(database), parent);
  /** @type {string | undefined} */
  let source;
  if (saved.length) {
    const newBase = dirname(folderOf(next));
    const backup = selectedStore ?? join(newBase, basename(folderOf(state)));
    const local = folderOf({ ...state, parent: null }, next.databasePath);
    source = await findStore(state, [backup, local, folderOf(state)], saved, { checkOnCopy: !unchanged }) ?? undefined;
    if (!source) throw new CatalogError('Исходная папка вложений недоступна. Выберите папку с копией файлов этой базы.');
    if (unchanged && sameFile(source, folderOf(state))) return null;
  }
  // Keep the Electron main process available during large copies. A short write transaction checks
  // that all referenced blobs and drafts are still present before publishing the new location.
  const rollback = await copyStore(source, next, saved, drafts);
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (readState(database)?.id !== state.id || !sameAttachments(saved, listAttachments(db)) || !draftsUnchanged()) {
        throw new CatalogError('Вложения изменились во время копирования. Повторите выбор папки.');
      }
      writeState(database, next);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return next;
  } catch (error) { rollback(); throw error; }
}
