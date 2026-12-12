import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { basename } from 'node:path';
import { CatalogError } from '../../shared/catalogError.js';
import { acceptsAttachment } from '../../shared/attachmentKinds.js';
import { publicFile } from './attachmentDrafts.js';
import { absolutePath, sameFile } from '../database/databaseFiles.js';
import { requireId } from './fileNames.js';
import { checkedBlob, folderOf, objectPath, openFolder, readState, recoverDrafts } from './storageFiles.js';
import { copyDraftBlob, downloadTo } from './fileTransfers.js';
import { removeDraft, sweepRemovedAttachments } from './cleanup.js';
import { activeStorage, changeFolder } from './storageLocation.js';

function report(error, message) {
  if (error instanceof CatalogError) return error;
  if (error.code === 'ENOSPC') return new CatalogError('На диске недостаточно свободного места.');
  return new CatalogError(message);
}

export class AttachmentStorage {
  #database;
  #profile;
  #drafts;
  #scanned = null;
  #active = 0;
  #moving = false;
  #closed = false;

  constructor(database, profile, catalog, drafts) {
    this.#database = database;
    this.#profile = profile;
    this.catalog = catalog;
    this.#drafts = drafts;
  }

  assertIdle() {
    if (this.#active || this.#moving) throw new CatalogError('Дождитесь завершения копирования файлов.');
  }

  #folder(state, create = false) {
    const folder = folderOf(state);
    if (create && !lstatSync(folder, { throwIfNoEntry: false }) && this.catalog.listAttachments().length) {
      throw new CatalogError('Папка с вложениями недоступна. Подключите диск или восстановите папку из копии.');
    }
    openFolder(state, create);
    if (this.#scanned !== folder) {
      recoverDrafts(folder, () => new Set(this.catalog.listAttachments().map(file => file.id)));
      this.#scanned = folder;
    }
    return folder;
  }

  location() {
    try {
      const state = activeStorage(this.#database, true);
      if (sameFile(state.databasePath, this.#database.filePath)) this.sweep();
      return { folder: folderOf(state), custom: state.parent !== null };
    } catch (error) { throw report(error, 'Не удалось прочитать настройки папки вложений.'); }
  }

  async duringMove(operation) {
    this.assertIdle();
    this.#moving = true;
    try { return await operation(); }
    finally { this.#moving = false; }
  }

  async setFolder(path) {
    return this.duringMove(() => this.#changeFolder(path));
  }

  async #changeFolder(path) {
    try {
      const drafts = this.#drafts.all();
      const unchanged = () => !this.#closed && this.#drafts.unchanged(drafts);
      const next = await changeFolder(this.#database, path, drafts, unchanged);
      if (next) {
        for (const draft of drafts) {
          const old = draft.state;
          draft.state = next;
          removeDraft(old, draft.id, true);
        }
      }
      return this.location();
    } catch (error) { throw report(error, 'Не удалось перенести вложения. Проверьте обе папки и права на запись.'); }
  }

  async copyFiles(files, commit, errorMessage) {
    if (this.#moving) throw new CatalogError('Дождитесь переноса вложений.');
    if (!files.length) return commit();
    const copies = new Map();
    let state;
    let committed = false;
    this.#active++;
    try {
      state = activeStorage(this.#database);
      const folder = this.#folder(state);
      for (const file of files) {
        const from = checkedBlob(folder, file);
        const id = randomUUID();
        await copyDraftBlob(from, folder, id);
        copies.set(file.id, id);
        checkedBlob(folder, { ...file, id });
      }
      if (this.#closed) throw new CatalogError('Окно программы уже закрыто.');
      const result = commit(() => {
        if (readState(this.#database)?.id !== state.id) throw new CatalogError('Папка вложений изменилась. Повторите копирование.');
        return copies;
      });
      committed = true;
      return result;
    } catch (error) { throw report(error, errorMessage + ' Проверьте папку вложений и права на запись.'); }
    finally {
      for (const id of copies.values()) removeDraft(state, id, !committed);
      this.#active--;
    }
  }

  async stage({ tableId, fieldKey, recordId = null }, paths) {
    if (this.#moving) throw new CatalogError('Дождитесь переноса вложений.');
    const selected = [];
    this.#active++;
    try {
      const field = this.catalog.getFileField({ tableId, fieldKey });
      if (!Array.isArray(paths) || (recordId !== null && (!Number.isSafeInteger(recordId) || recordId < 1))) {
        throw new CatalogError('Не удалось определить запись для вложений.');
      }
      const state = activeStorage(this.#database);
      const folder = this.#folder(state, true);
      for (const path of paths) {
        const from = absolutePath(path);
        const name = basename(from);
        const stat = lstatSync(from);
        if (!stat.isFile() || !acceptsAttachment(field.fileKind, name)) throw new CatalogError('Файл не подходит для этого поля: ' + name);
        const id = randomUUID();
        const item = { id, name, size: stat.size, tableId, fieldKey, recordId, state };
        await copyDraftBlob(from, folder, id);
        selected.push(item);
        item.size = lstatSync(objectPath(folder, id)).size;
      }
      if (this.#closed) throw new CatalogError('Окно программы уже закрыто.');
      this.#drafts.add(selected);
      return selected.map(publicFile);
    } catch (error) {
      for (const item of selected) removeDraft(item.state, item.id, true);
      throw report(error, 'Не удалось прикрепить файлы. Проверьте файлы и доступ к папке вложений.');
    } finally { this.#active--; }
  }

  discard(ids) { this.#drafts.discard(ids); }

  describe(id) {
    const file = this.#drafts.get(requireId(id)) ?? this.catalog.getAttachment(id);
    if (!file) throw new CatalogError('Вложение не найдено.');
    return publicFile(file);
  }

  #filePath(file) {
    const state = this.#drafts.get(file.id)?.state ?? activeStorage(this.#database);
    return checkedBlob(this.#folder(state), file);
  }

  photoSource(owner) {
    try {
      const file = this.catalog.getImageAttachment(owner);
      return { path: this.#filePath(file), size: file.size };
    } catch (error) { throw report(error, 'Не удалось прочитать изображение. Проверьте папку вложений.'); }
  }

  async download(id, path) {
    if (this.#moving) throw new CatalogError('Дождитесь переноса вложений.');
    this.#active++;
    try {
      const item = this.describe(id);
      const source = this.#filePath(item);
      await downloadTo(source, path, this.#database.filePath, this.#profile);
    } catch (error) { throw report(error, 'Не удалось сохранить вложение. Проверьте путь и права на запись.'); }
    finally { this.#active--; }
  }

  sweep() { sweepRemovedAttachments(this.catalog, this.#database.filePath); }

  reset() { this.#drafts.clear(); this.#scanned = null; }
  close() { this.#closed = true; this.reset(); }
}
