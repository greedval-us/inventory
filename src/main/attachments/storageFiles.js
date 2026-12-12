/** @import { AttachmentDraft, StorageState } from './types' */
/** @import { Attachment } from '../../shared/catalogTypes' */
/** @import { DatabaseHandle } from '../database/types' */
import { randomUUID } from 'node:crypto';
import {
  lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync,
  unlinkSync, writeFileSync,
} from 'node:fs';
import { lstat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { CatalogError } from '../../shared/catalogError.js';
import { absolutePath, sameFile } from '../database/databaseFiles.js';
import { requireId, uuidPattern } from './fileNames.js';
import { errorCode } from '../systemError.js';

const managedName = new RegExp('^Inventory-' + uuidPattern + '$', 'i');
const draftName = new RegExp('^draft-(\\d+)-(' + uuidPattern + ')$');
const marker = '.inventory-storage.json';
const key = 'attachmentStorage';

/** @param {string} databasePath @param {string | null} [parent] @returns {StorageState} */
export function newState(databasePath, parent = null) {
  return { id: randomUUID(), databasePath, parent };
}

/** @param {DatabaseHandle} database */
export function readState(database) {
  const row = database.open().prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? decodeState(row.value) : null;
}

/** @param {unknown} encoded @returns {StorageState} */
export function decodeState(encoded) {
  try {
    if (typeof encoded !== 'string') throw new TypeError();
    /** @type {unknown} */
    const value = JSON.parse(encoded);
    if (!value || typeof value !== 'object' || !('id' in value) || !('databasePath' in value) || !('parent' in value)) {
      throw new TypeError();
    }
    const { id, databasePath, parent } = value;
    return { id: requireId(id), databasePath: absolutePath(databasePath), parent: parent === null ? null : absolutePath(parent) };
  } catch {
    throw new CatalogError('Повреждены настройки папки вложений этой базы.');
  }
}

/** @param {DatabaseHandle} database @param {StorageState} state */
export function writeState(database, state, initial = false) {
  const sql = initial ? 'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)'
    : 'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value';
  database.open().prepare(sql).run(key, JSON.stringify(state));
}

/** @param {StorageState} state */
export function folderOf(state, dbPath = state.databasePath) {
  return join(state.parent ?? join(dirname(dbPath), 'inventory-files'), 'Inventory-' + requireId(state.id));
}

/** @param {string} path */
export function insideManagedFolder(path) {
  let parent = path;
  while (parent !== dirname(parent)) {
    if (managedName.test(basename(parent))) return true;
    parent = dirname(parent);
  }
  return false;
}

/** @param {string} folder */
function requireDirectory(folder) {
  const stat = lstatSync(folder);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new CatalogError('Папка вложений недоступна или заменена ссылкой.');
}

/** @param {string} folder @param {StorageState} state */
function checkMarker(folder, state) {
  requireDirectory(dirname(folder));
  requireDirectory(folder);
  const file = join(folder, marker);
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 65536) throw new CatalogError('Неверный служебный файл папки вложений.');
  /** @type {unknown} */
  const owner = JSON.parse(readFileSync(file, 'utf8'));
  if (!owner || typeof owner !== 'object' || !('id' in owner) || owner.id !== state.id
    || !('databasePath' in owner) || typeof owner.databasePath !== 'string' || !sameFile(owner.databasePath, state.databasePath)) {
    throw new CatalogError('Эта папка вложений принадлежит другой базе.');
  }
}

/** @param {StorageState} state */
export function openFolder(state, create = false, candidate = folderOf(state)) {
  if (create && !state.parent) {
    try { mkdirSync(dirname(candidate)); } catch (error) { if (errorCode(error) !== 'EEXIST') throw error; }
  }
  requireDirectory(dirname(candidate));
  if (create) {
    let created = false;
    try { mkdirSync(candidate); created = true; } catch (error) { if (errorCode(error) !== 'EEXIST') throw error; }
    if (created) {
      try {
        writeFileSync(join(candidate, marker), JSON.stringify({ id: state.id, databasePath: state.databasePath }), { flag: 'wx' });
      } catch (error) {
        try { rmdirSync(candidate); } catch {}
        throw error;
      }
    }
  }
  checkMarker(candidate, state);
  return candidate;
}

/**
 * @param {StorageState} state
 * @param {readonly string[]} candidates
 * @param {readonly Attachment[]} saved
 */
export async function findStore(state, candidates, saved, { checkOnCopy = false } = {}) {
  const paths = [...new Set(candidates.filter(Boolean))];
  for (const path of paths) {
    try {
      const folder = openFolder(state, false, path);
      // Try a local backup before touching a potentially offline original.
      // With no fallback left, a move can validate files incrementally as it copies.
      if (!checkOnCopy || path !== paths.at(-1)) {
        for (const file of saved) checkSize(await lstat(objectPath(folder, file.id)), file);
      }
      return folder;
    } catch { /* Try the next folder with a matching owner and a complete set of files. */ }
  }
  return null;
}

/** @param {string} folder @param {string} id */
export function objectPath(folder, id) {
  return join(folder, requireId(id) + '.blob');
}

/** @param {string} folder @param {Attachment} attachment */
export function checkedBlob(folder, attachment) {
  const path = objectPath(folder, attachment.id);
  checkSize(lstatSync(path, { throwIfNoEntry: false }), attachment);
  return path;
}

/** @param {import('node:fs').Stats | undefined} stat @param {Attachment} attachment */
function checkSize(stat, attachment) {
  if (!stat?.isFile() || stat.size !== attachment.size) {
    throw new CatalogError('Файл вложения отсутствует или изменён: ' + attachment.name);
  }
}

/** @param {string} path */
export function removeFile(path) {
  try { unlinkSync(path); } catch (error) { if (errorCode(error) !== 'ENOENT') throw error; }
}

/** @param {string} folder @param {string} id */
export function draftPath(folder, id) {
  return join(folder, 'draft-' + process.pid + '-' + requireId(id));
}

// A draft marker is written before copying bytes. After a crash, only reclaim drafts of exited
// processes, and consult committed attachment IDs before removing a blob.
/** @param {string} folder @param {() => ReadonlySet<string>} savedIds */
export function recoverDrafts(folder, savedIds) {
  /** @type {{name: string, id: string}[]} */
  const abandoned = [];
  for (const name of readdirSync(folder)) {
    const match = draftName.exec(name);
    if (!match?.[2]) continue;
    try { process.kill(Number(match[1]), 0); }
    catch (error) {
      if (errorCode(error) === 'ESRCH') abandoned.push({ name, id: match[2] });
    }
  }
  if (!abandoned.length) return;
  const saved = savedIds();
  for (const { name, id } of abandoned) {
    if (!saved.has(id)) removeFile(objectPath(folder, id));
    removeFile(join(folder, name));
  }
}

// Each transfer owns its fresh namespace. Rollback never enumerates or removes user files.
/**
 * @param {string | undefined} source
 * @param {StorageState} state
 * @param {readonly Attachment[]} saved
 * @param {readonly AttachmentDraft[]} drafts
 */
export function prepareCopy(source, state, saved, drafts) {
  const target = folderOf(state);
  if (lstatSync(target, { throwIfNoEntry: false })) throw new CatalogError('Папка вложений уже существует.');
  const parentExisted = Boolean(lstatSync(dirname(target), { throwIfNoEntry: false }));
  /** @type {string[]} */
  const created = [];
  openFolder(state, true);
  /** @returns {Generator<[string, string], void, void>} */
  function* files() {
    for (const attachment of saved) {
      if (!source) throw new CatalogError('Исходная папка вложений недоступна.');
      const to = objectPath(target, attachment.id);
      yield [checkedBlob(source, attachment), to];
      created.push(to);
    }
    // Unsaved files belong to this session, even when the saved files come from a backup.
    for (const file of drafts) {
      const { id } = file;
      const to = objectPath(target, id);
      yield [checkedBlob(openFolder(file.state), file), to];
      created.push(to);
      const draft = draftPath(target, id);
      writeFileSync(draft, '', { flag: 'wx' });
      created.push(draft);
    }
  }
  const rollback = () => {
    openFolder(state);
    for (const file of created) removeFile(file);
    removeFile(join(target, marker));
    const dirs = parentExisted ? [target] : [target, dirname(target)];
    for (const dir of dirs) {
      try { rmdirSync(dir); } catch (error) { if (errorCode(error) !== 'ENOTEMPTY') throw error; }
    }
  };
  return { files: files(), rollback };
}
