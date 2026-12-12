import { sameFile } from '../database/databaseFiles.js';
import { decodeState, draftPath, objectPath, openFolder, removeFile } from './storageFiles.js';

/** @param {() => void} action */
export function quietly(action) {
  // Interrupted cleanup is retried from the draft markers and the database deletion queue.
  try { action(); } catch (error) { console.warn('Inventory attachment cleanup:', error instanceof Error ? error.message : error); }
}

/** @param {import('./types').StorageState} state @param {string} id @param {boolean} includeBlob */
export function removeDraft(state, id, includeBlob) {
  quietly(() => {
    const folder = openFolder(state);
    if (includeBlob) removeFile(objectPath(folder, id));
    removeFile(draftPath(folder, id));
  });
}

/** @param {string | null} storage @param {string | null} databasePath */
function cleanupFolder(storage, databasePath) {
  const state = storage && decodeState(storage);
  // A snapshot inherits the deletion queue, but the original database owns those files.
  if (!state || !sameFile(state.databasePath, databasePath)) return null;
  return openFolder(state);
}

/** @param {import('./types').CleanupCatalog} catalog @param {string | null} databasePath */
export function sweepRemovedAttachments(catalog, databasePath) {
  quietly(() => {
    /** @type {Map<string | null, string | null | false>} */
    const folders = new Map();
    /** @type {string[]} */
    const completed = [];
    for (const { id, storage } of catalog.listRemovedAttachments()) {
      if (!folders.has(storage)) {
        try { folders.set(storage, cleanupFolder(storage, databasePath)); }
        catch { folders.set(storage, false); } // Retry unavailable folders on the next pass.
      }
      const folder = folders.get(storage);
      if (folder === false) continue;
      quietly(() => {
        if (folder) removeFile(objectPath(folder, id));
        completed.push(id);
      });
    }
    if (completed.length) catalog.forgetRemovedAttachments(completed);
  });
}
