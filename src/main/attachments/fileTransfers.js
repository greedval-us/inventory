import { randomUUID } from 'node:crypto';
import { constants, lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, open, rename } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { CatalogError } from '../../shared/catalogError.js';
import { absolutePath, databaseLocationPath, databaseSidecars, sameFile } from '../database/databaseFiles.js';
import { draftPath, insideManagedFolder, objectPath, prepareCopy, removeFile } from './storageFiles.js';
import { quietly } from './cleanup.js';
import { isValidWindowsName } from './fileNames.js';
import { errorCode } from '../systemError.js';

/** @param {string} from @param {string} to */
async function copyBlob(from, to) {
  await copyFile(from, to, constants.COPYFILE_EXCL);
  try {
    await chmod(to, 0o600);
    const handle = await open(to, 'r+');
    try { await handle.sync(); } finally { await handle.close(); }
  } catch (error) { removeFile(to); throw error; }
}

/** @param {string} from @param {string} folder @param {string} id */
export async function copyDraftBlob(from, folder, id) {
  const marker = draftPath(folder, id);
  const to = objectPath(folder, id);
  writeFileSync(marker, '', { flag: 'wx' });
  try { await copyBlob(from, to); }
  catch (error) {
    // Preserve the recovery marker if cleanup of our new blob failed (e.g. a Windows file lock).
    quietly(() => {
      if (errorCode(error) === 'EEXIST' || !lstatSync(to, { throwIfNoEntry: false })) removeFile(marker);
    });
    throw error;
  }
}

/**
 * @param {string | undefined} source
 * @param {import('./types').StorageState} state
 * @param {readonly import('../../shared/catalogTypes').Attachment[]} saved
 * @param {readonly import('./types').AttachmentDraft[]} drafts
 */
export async function copyStore(source, state, saved, drafts) {
  const plan = prepareCopy(source, state, saved, drafts);
  try {
    for (const [from, to] of plan.files) await copyBlob(from, to);
    return plan.rollback;
  } catch (error) { plan.rollback(); throw error; }
}

/** @param {string} path @param {string} databasePath @param {string} profile */
function destination(path, databasePath, profile) {
  const target = absolutePath(path);
  const dir = realpathSync.native(dirname(target));
  const name = basename(target);
  const result = join(dir, name);
  const protectedFiles = [databasePath, ...databaseSidecars(databasePath), databaseLocationPath(profile)];
  const existing = lstatSync(result, { throwIfNoEntry: false });
  const invalidName = process.platform === 'win32' && !isValidWindowsName(name);
  if (!name || invalidName || insideManagedFolder(dir) || (existing && !existing.isFile()) || protectedFiles.some(file =>
    sameFile(file, result) || (process.platform === 'win32' && file.toLowerCase() === result.toLowerCase()))) {
    throw new CatalogError('Выберите отдельный файл вне служебных файлов Inventory.');
  }
  return result;
}

/** @param {string} source @param {string} path @param {string} databasePath @param {string} profile */
export async function downloadTo(source, path, databasePath, profile) {
  const target = destination(path, databasePath, profile);
  const temporary = join(dirname(target), '.inventory-' + randomUUID() + '.tmp');
  await copyBlob(source, temporary);
  try {
    destination(target, databasePath, profile);
    await rename(temporary, target);
  } finally { removeFile(temporary); }
}
