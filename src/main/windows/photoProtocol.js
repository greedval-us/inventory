import { randomUUID } from 'node:crypto';

/** @import { FileRequest } from '../../shared/inventoryApi' */
/** @import { DialogContext } from '../ipc/types' */
/**
 * @typedef {{
 *   owner: FileRequest, url: string, window: Electron.BrowserWindow,
 *   database: string | null, revision: number
 * }} PhotoGrant
 * @typedef {{ statusCode: 404 | 415, data: null }
 *   | { statusCode: 200, data: import('node:stream').Readable, headers: Record<string, string> }} PhotoResponse
 */

export const photoScheme = 'inventory-photo';

/**
 * @param {Pick<DialogContext['services'], 'info' | 'databaseRevision' | 'attachments'>} services
 * @param {DialogContext['getWindow']} getWindow
 */
export function createPhotoProtocol(services, getWindow) {
  // There is one viewer per application window. A new request replaces its previous capability.
  /** @type {PhotoGrant | undefined} */
  let grant;
  /** @param {FileRequest} input */
  async function preview(input) {
    const { id, tableId, recordId, fieldKey } = input ?? {};
    const owner = { id, tableId, recordId, fieldKey };
    const window = getWindow();
    const database = services.info.databasePath;
    const revision = services.databaseRevision;
    await services.attachments.prepareStorage();
    if (!window || window !== getWindow() || window.isDestroyed()
      || database !== services.info.databasePath || revision !== services.databaseRevision) {
      throw new Error('Окно или база данных изменились.');
    }
    services.attachments.photoSource(owner);
    const url = photoScheme + '://preview/' + randomUUID();
    grant = { owner, url, window, database, revision };
    return url;
  }

  /** @param {Pick<Electron.ProtocolRequest, 'url' | 'method'>} request @returns {Promise<PhotoResponse>} */
  async function respond(request) {
    const ticket = grant;
    if (!ticket) return { statusCode: 404, data: null };
    const valid = () => grant === ticket && ticket.window === getWindow() && !ticket.window.isDestroyed()
      && ticket.database === services.info.databasePath && ticket.revision === services.databaseRevision;
    if (!valid() || request.url !== ticket.url || request.method !== 'GET') return { statusCode: 404, data: null };
    /** @type {import('../attachments/types').PhotoStream | null} */
    let file = null;
    try {
      const { openPhotoStream } = await import('../attachments/photoStream.js');
      if (!valid()) return { statusCode: 404, data: null };
      // A draft may have been removed, the row deleted or its field changed after the URL was issued.
      const source = services.attachments.photoSource(ticket.owner);
      file = await openPhotoStream(source, valid);
      if (!file) return { statusCode: 415, data: null };
      if (!valid() || services.attachments.photoSource(ticket.owner).path !== source.path) {
        file.data.destroy();
        return { statusCode: 404, data: null };
      }
      return {
        statusCode: 200,
        headers: {
          'Content-Type': file.mime,
          'Content-Length': String(file.length),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'",
        },
        data: file.data,
      };
    } catch {
      file?.data.destroy();
      return { statusCode: 404, data: null };
    }
  }

  return { preview, respond };
}
