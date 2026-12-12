const { join } = require('node:path');
const { fileURLToPath } = require('node:url');

// This module replaces node:sqlite only in the Electron 22 bundle.
const directory = join(process.resourcesPath, 'sqlite');
/** @typedef {{ nativeBinding: string, readonly: boolean, fileMustExist?: boolean }} OpenOptions */
/** @typedef {{ backup(target: string): Promise<{ totalPages: number, remainingPages: number }> }} LegacyBackup */
/** @typedef {Pick<import('node:sqlite').StatementSync, 'get' | 'all' | 'run' | 'iterate'>} LegacyStatement */
/** @typedef {LegacyBackup & { exec(sql: string): void, prepare(sql: string): LegacyStatement, close(): void }} LegacyConnection */
/** @type {new (file: string, options: OpenOptions) => LegacyConnection} */
const Database = require(join(directory, 'lib'));

class DatabaseSync extends Database {
  /** @param {string} filename */
  constructor(filename, { readOnly = false } = {}) {
    /** @type {OpenOptions} */
    const options = { nativeBinding: join(directory, 'better_sqlite3.node'), readonly: readOnly };
    if (filename.startsWith('file:')) {
      let url = new URL(filename);
      if (url.search !== '?mode=rw' || url.hash) throw new TypeError('Unsupported SQLite file URL');
      if (!url.host && url.pathname.startsWith('//')) url = new URL('file:' + url.pathname);
      filename = fileURLToPath(url);
      options.fileMustExist = true;
    }
    super(filename, options);
  }
}

// better-sqlite3 yields between batches of pages, as does node:sqlite's online backup.
/** @param {LegacyBackup} db @param {string} target */
function backup(db, target) {
  return db.backup(target);
}

module.exports = { DatabaseSync, backup };
