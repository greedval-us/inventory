import { sameFile } from '../database/databaseFiles.js';
import { decodeState, draftPath, objectPath, openFolder, removeFile } from './storageFiles.js';

export function quietly(action) {
  // Interrupted cleanup is retried from the draft markers and the database deletion queue.
  try { action(); } catch (error) { console.warn('Inventory attachment cleanup:', error.message); }
}

export function removeDraft(state, id, includeBlob) {
  quietly(() => {
    const folder = openFolder(state);
    if (includeBlob) removeFile(objectPath(folder, id));
    removeFile(draftPath(folder, id));
  });
}

function cleanupFolder(storage, databasePath) {
  const state = storage && decodeState(storage);
  // A snapshot inherits the deletion queue, but the original database owns those files.
  if (!state || !sameFile(state.databasePath, databasePath)) return null;
  return openFolder(state);
}

export function sweepRemovedAttachments(catalog, databasePath) {
  quietly(() => {
    const folders = new Map();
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
