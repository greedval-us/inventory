import { randomUUID } from 'node:crypto';
import { constants, lstatSync, statSync, unlinkSync } from 'node:fs';
import { copyFile, link, open } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import sqlite from 'node:sqlite';
import { CatalogError } from '../../shared/catalogError.js';
import { existingDatabaseUri } from './Database.js';
import { errorCode } from '../systemError.js';
import { dbNumber } from './values.js';

// Node 22.13 predates the online backup API. Both packaged drivers provide it.
/** @type {Partial<Pick<typeof sqlite, 'backup'>>} */
const driver = sqlite;

/** @param {string} folder */
export function defaultDatabasePath(folder) {
  return join(folder, 'inventory.sqlite');
}

/** @param {string} userData */
export function databaseLocationPath(userData) {
  return join(userData, 'database-location.json');
}

/** @param {string} path */
export function databaseSidecars(path) {
  return ['-wal', '-shm', '-journal'].map(suffix => path + suffix);
}

/** @param {unknown} value */
export function absolutePath(value) {
  if (typeof value !== 'string' || !isAbsolute(value) || value.includes('\0')) {
    throw new CatalogError('Выберите полный путь на диске.');
  }
  return resolve(value);
}

/**
 * @param {import('node:fs').BigIntStats | undefined} first
 * @param {import('node:fs').BigIntStats | undefined} second
 */
function matchesFile(first, second) {
  return first && second && first.ino !== 0n && first.ino === second.ino && first.dev === second.dev;
}

/** @param {string | null | undefined} first @param {string | null | undefined} second */
export function sameFile(first, second) {
  if (!first || !second) return false;
  if (first === second) return true;
  const options = /** @type {const} */ ({ bigint: true, throwIfNoEntry: false });
  try {
    return Boolean(matchesFile(statSync(first, options), statSync(second, options)));
  } catch {
    // The old disk can be offline or inaccessible while the user chooses a replacement.
    return false;
  }
}

/** @param {string} target */
function hasSidecars(target) {
  return databaseSidecars(target).some(path => lstatSync(path, { throwIfNoEntry: false }));
}

function targetOccupied() {
  return new CatalogError('По выбранному пути уже есть файл или служебные файлы SQLite. Выберите другое имя или папку либо откройте существующую базу.');
}

/** @param {string} target */
export function assertTargetAvailable(target) {
  if (lstatSync(target, { throwIfNoEntry: false }) || hasSidecars(target)) throw targetOccupied();
}

/** @param {sqlite.DatabaseSync} connection @param {string} target */
export async function snapshotDatabase(connection, target) {
  assertTargetAvailable(target);
  const temp = join(dirname(target), '.inventory-' + randomUUID() + '.tmp');
  const fd = await open(temp, 'wx', 0o600);
  let copied = false;
  try {
    try {
      // Both Electron runtimes copy committed pages, including WAL, in asynchronous batches.
      if (driver.backup) await driver.backup(connection, temp);
      else connection.prepare('VACUUM INTO ?').run(temp); // Older Node 22 development runtimes.
      await fd.sync();
    } finally {
      await fd.close();
    }
    try {
      await link(temp, target);
    } catch (error) {
      if (errorCode(error) === 'EEXIST') throw error;
      // FAT/exFAT and some network drives do not support hard links.
      await copyFile(temp, target, constants.COPYFILE_EXCL);
      copied = true;
    }
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw targetOccupied();
    throw error;
  } finally {
    unlinkSync(temp);
  }

  const created = lstatSync(target, { bigint: true });
  const discard = () => {
    const current = lstatSync(target, { bigint: true, throwIfNoEntry: false });
    if (matchesFile(created, current)) unlinkSync(target);
  };
  try {
    if (copied) {
      const targetFd = await open(target, 'r+');
      try { await targetFd.sync(); } finally { await targetFd.close(); }
    }
    if (hasSidecars(target)) throw targetOccupied();
  } catch (error) {
    discard();
    throw error;
  }
  return discard;
}

/** @param {string} path @param {string} target @param {() => Promise<void>} publish */
export async function withFileSnapshot(path, target, publish) {
  // A separate reader keeps application writes visible via data_version, including local writes.
  // Pin a WAL snapshot so a stream of edits cannot restart the backup indefinitely.
  const source = new sqlite.DatabaseSync(existingDatabaseUri(path));
  /** @type {(() => void) | undefined} */
  let discard;
  try {
    const version = source.prepare('PRAGMA data_version');
    source.exec('PRAGMA busy_timeout = 0');
    if (driver.backup) source.exec('BEGIN');
    const before = dbNumber(version.get()?.data_version);
    discard = await snapshotDatabase(source, target);
    if (driver.backup) source.exec('ROLLBACK');
    // Refuse a half-finished edit instead of waiting on the Electron main thread.
    // Keep this short lock until the application publishes the new location.
    try { source.exec('BEGIN IMMEDIATE'); }
    catch { throw new CatalogError('База занята. Завершите запись и повторите перенос.'); }
    if (dbNumber(version.get()?.data_version) !== before) {
      throw new CatalogError('Данные изменились во время копирования. Повторите перенос базы.');
    }
    await publish();
  } catch (error) {
    discard?.();
    throw error;
  } finally {
    source.close();
  }
}
