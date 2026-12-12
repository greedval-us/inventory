import { formatCellValue, normalizeLabel } from '../../shared/catalogFields.js';
import type { FieldType, Cell, TableSchema } from '../../shared/catalogTypes';

export type * from '../../shared/catalogTypes';

export function registryFieldLabels(tables: TableSchema[]): string[] {
  const labels = new Map<string, string>();
  for (const table of tables) {
    for (const field of table.fields) {
      const key = normalizeLabel(field.label);
      if (!labels.has(key)) labels.set(key, field.label);
    }
  }
  return Array.from(labels.values());
}

export function displayCell(type: FieldType, value: Cell | undefined) {
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return '—';
  return formatCellValue(type, value);
}

export function errorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '';
  return message || fallback;
}
