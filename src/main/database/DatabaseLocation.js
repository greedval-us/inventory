import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { CatalogError } from '../../shared/catalogError.js';
import { Database } from './Database.js';
import { errorCode } from '../systemError.js';
/** @import { DatabaseTransfer, SwitchOptions } from './types' */
import { absolutePath, assertTargetAvailable, databaseLocationPath, defaultDatabasePath, sameFile, snapshotDatabase, withFileSnapshot } from './databaseFiles.js';

/** @param {unknown} error @param {string} message */
function locationError(error, message) {
  return error instanceof CatalogError ? error : new CatalogError(message);
}

/** @param {string} settingsPath @param {string} databasePath */
function saveLocation(settingsPath, databasePath) {
  mkdirSync(dirname(settingsPath), { recursive: true });
  const temp = settingsPath + '.' + randomUUID() + '.tmp';
  try {
    const fd = openSync(temp, 'wx', 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ databasePath }));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, settingsPath);
  } catch (error) {
    if (errorCode(error) !== 'EEXIST') rmSync(temp, { force: true });
    throw new CatalogError('Не удалось сохранить выбранный путь в профиле приложения.');
  }
}

export class DatabaseLocation {
  /** @type {Database | undefined} */
  #database;
  #settingsPath;
  #explicit = false;
  #closed = false;

  /** @param {string} userData */
  constructor(userData) {
    this.#settingsPath = databaseLocationPath(userData);
    try {
      /** @type {unknown} */
      const settings = JSON.parse(readFileSync(this.#settingsPath, 'utf8'));
      if (settings && typeof settings === 'object' && 'databasePath' in settings) {
        this.#database = new Database(absolutePath(settings.databasePath), true);
        this.#explicit = true;
      }
    } catch (error) {
      if (errorCode(error) === 'ENOENT' && !lstatSync(this.#settingsPath, { throwIfNoEntry: false })) {
        this.#database = new Database(defaultDatabasePath(join(userData, 'data')));
      }
      // A damaged or inaccessible setting must not cause the app to create a new, empty database.
    }
  }

  get filePath() {
    return this.#database?.filePath ?? null;
  }

  open() {
    if (this.#closed) throw new CatalogError('Окно программы уже закрыто.');
    if (!this.#database) throw new CatalogError('Не удалось прочитать путь к базе. Выберите файл Inventory в настройках.');
    try {
      return this.#database.open();
    } catch (error) {
      throw locationError(error, 'Не удалось открыть базу Inventory. Проверьте доступ к диску или выберите другой файл в настройках.');
    }
  }

  /** @param {string} filePath @param {NonNullable<SwitchOptions['stage']>} stage */
  async openFile(filePath, stage) {
    if (this.#closed) throw new CatalogError('Окно программы уже закрыто.');
    try {
      const target = realpathSync.native(absolutePath(filePath));
      if (this.#database && sameFile(this.#database.filePath, target)) {
        this.#database.open(true);
        if (!this.#explicit) {
          saveLocation(this.#settingsPath, this.#database.filePath);
          this.#explicit = true;
        }
        return;
      }
      await this.#switchTo(target, { stage });
    } catch (error) {
      throw locationError(error, 'Не удалось открыть выбранный файл Inventory. Проверьте файл и права на запись.');
    }
  }

  /** @param {string} folder @param {(target: string) => Promise<DatabaseTransfer>} stage */
  async relocate(folder, stage) {
    /** @type {DatabaseTransfer | undefined} */
    let transfer;
    try {
      const target = defaultDatabasePath(realpathSync.native(absolutePath(folder)));
      this.open();
      const source = absolutePath(this.filePath);
      if (sameFile(source, target)) return;
      assertTargetAvailable(target);
      transfer = await stage(target);
      // Capture any changes made while staging. Validate the resulting snapshot before publication.
      const { prepare } = transfer;
      await withFileSnapshot(source, target, () => this.#switchTo(target, { prepare }));
    } catch (error) {
      transfer?.rollback?.();
      throw locationError(error, 'Не удалось скопировать базу. Проверьте свободное место на диске и права на запись в папку.');
    }
  }

  /** @param {string} filePath */
  async createFile(filePath) {
    const blank = new Database(':memory:');
    try {
      const path = absolutePath(filePath);
      const target = join(realpathSync.native(dirname(path)), basename(path));
      // Publish a migrated, empty database without reading or copying the active file.
      const discard = await snapshotDatabase(blank.open(), target);
      try {
        await this.#switchTo(target);
      } catch (error) {
        discard();
        throw error;
      }
    } catch (error) {
      throw locationError(error, 'Не удалось создать базу. Проверьте выбранную папку, свободное место и права на запись.');
    } finally {
      blank.close();
    }
  }

  /** @param {string} target @param {SwitchOptions} [options] */
  async #switchTo(target, { stage, prepare } = {}) {
    if (sameFile(this.#settingsPath, target)) throw new CatalogError('Выберите файл базы Inventory.');
    const selected = new Database(target, true);
    /** @type {DatabaseTransfer | undefined} */
    let transfer;
    /** @type {ReturnType<DatabaseTransfer['prepare']>} */
    let undo;
    try {
      selected.open();
      if (stage) transfer = await stage(selected);
      if (this.#closed) throw new CatalogError('Окно программы уже закрыто.');
      undo = (transfer?.prepare ?? prepare)?.(selected);
      this.#database?.close();
      saveLocation(this.#settingsPath, target);
    } catch (error) {
      try {
        undo?.();
        transfer?.rollback?.();
      } finally { selected.close(); }
      throw error;
    }
    this.#database = selected;
    this.#explicit = true;
  }

  close() {
    this.#closed = true;
    this.#database?.close();
  }
}
