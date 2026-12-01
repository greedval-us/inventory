import { CatalogError } from '../../shared/catalogError.js';

// The caller supplies catalog_tables or catalog_collections and holds the write transaction.
export function placeRelative(db, table, item, anchor, placement) {
  if (placement !== 'before' && placement !== 'after') throw new CatalogError('Укажите место для перемещения.');
  if (item.id === anchor.id) return;
  // Removing the item shifts the insertion point one slot to the left when moving down.
  const insertion = anchor.position + (placement === 'after' ? 1 : 0);
  const position = insertion > item.position ? insertion - 1 : insertion;
  if (position === item.position) return;
  const shift = position < item.position ? 1 : -1;
  db.prepare(`UPDATE ${table} SET position = position + ? WHERE position BETWEEN ? AND ?`)
    .run(shift, Math.min(item.position, position), Math.max(item.position, position));
  db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`).run(position, item.id);
}
