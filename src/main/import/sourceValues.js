import { Readable } from 'node:stream';
import JSZip from 'jszip';
import { SaxesParser } from 'saxes';
import { CatalogError } from '../../shared/catalogError.js';
import { cellValue } from '../catalog/cellValues.js';

async function parsePart(archive, path, parser) {
  const entry = archive.file(path) ?? archive.file('/' + path);
  // JSZip's readable-stream v2 has no async iterator. Decode UTF-8 across chunk boundaries.
  const input = new Readable().wrap(entry.nodeStream()).setEncoding('utf8');
  for await (const chunk of input) parser.write(chunk);
  parser.close();
}

async function worksheetPaths(archive) {
  const targets = new Map();
  const relationships = new SaxesParser();
  relationships.on('opentag', ({ name, attributes }) => {
    if (name === 'Relationship') targets.set(attributes.Id, attributes.Target.trim());
  });
  await parsePart(archive, 'xl/_rels/workbook.xml.rels', relationships);

  // A sheet's id does not necessarily match the number in its filename.
  const paths = new Map();
  const workbook = new SaxesParser();
  workbook.on('opentag', ({ name, attributes }) => {
    if (name !== 'sheet') return;
    const target = targets.get(attributes['r:id']);
    if (target) paths.set(Number(attributes.sheetId), target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  });
  await parsePart(archive, 'xl/workbook.xml', workbook);
  return paths;
}

function isoDate(raw) {
  const parts = /^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d)(?::(\d\d)(?:\.(\d{1,3})0*)?)?Z?)?$/.exec(raw);
  if (parts) {
    const [, day, time = '00:00', seconds = '00', fraction = ''] = parts;
    const iso = day + 'T' + time + ':' + seconds + '.' + fraction.padEnd(3, '0') + 'Z';
    const date = new Date(iso);
    if (Number.isFinite(date.getTime()) && date.toISOString() === iso) return date;
  }
  return new CatalogError('Некорректная или неподдерживаемая дата ISO в ячейке Excel.');
}

function losesPrecision(raw) {
  const number = Number(raw);
  if (Number.isFinite(number) && String(number) === raw && (!Number.isInteger(number) || Number.isSafeInteger(number))) return false;
  // Reuse the catalog's decimal rules for exponents, padded values and large integers.
  try {
    return cellValue({ type: 'number', label: 'Excel' }, raw) !== number;
  } catch (error) {
    if (!(error instanceof CatalogError)) throw error;
    return true;
  }
}

function worksheetParser(sheet, originals) {
  const parser = new SaxesParser();
  let inSheetData = false;
  let cell;
  let value;
  parser.on('opentag', ({ name, attributes }) => {
    if (name === 'sheetData') inSheetData = true;
    if (inSheetData && name === 'c') cell = attributes;
    if (name === 'v' && cell && (!cell.t || cell.t === 'n' || cell.t === 'd')) value = '';
  });
  function append(text) {
    if (value !== undefined) value += text;
  }
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', ({ name }) => {
    if (name === 'sheetData') inSheetData = false;
    if (name === 'c') cell = undefined;
    if (name !== 'v' || value === undefined) return;
    const raw = value.trim();
    value = undefined;
    if (!raw || (cell.t !== 'd' && !losesPrecision(raw))) return;
    const target = sheet.findCell(cell.r);
    if (cell.t === 'd') originals.set(target, isoDate(raw));
    else if (!(target.value instanceof Date) && !(target.result instanceof Date)) originals.set(target, raw);
  });
  return parser;
}

// ExcelJS parses numeric cells and cached formula results as floats, including ISO
// dates (t="d"). Retain only values that need the original XML representation.
export async function sourceValues(bytes, sheets) {
  const archive = await JSZip.loadAsync(bytes);
  const paths = await worksheetPaths(archive);
  const originals = new WeakMap();
  for (const sheet of sheets) {
    await parsePart(archive, paths.get(sheet.id), worksheetParser(sheet, originals));
  }
  return originals;
}
