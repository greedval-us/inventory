import { Readable } from 'node:stream';
import JSZip from 'jszip';
import { SaxesParser } from 'saxes';
import { CatalogError } from '../../shared/catalogError.js';
import { cellValue } from '../catalog/cellValues.js';

/** @import { Cell, Worksheet } from 'exceljs' */
/** @typedef {WeakMap<Cell, string | Date | CatalogError>} OriginalValues */
/** @typedef {SaxesParser<{ xmlns: false }>} Parser */
// ExcelJS 4.4 also accepts an A1 reference, missing from the worksheet declaration.
/** @typedef {Worksheet & {findCell(address: string): Cell | undefined}} AddressedSheet */

/** @param {JSZip} archive @param {string} path @param {Parser} parser */
async function parsePart(archive, path, parser) {
  const entry = archive.file(path) ?? archive.file('/' + path);
  if (!entry) throw new CatalogError('В книге Excel отсутствует часть данных.');
  // JSZip's readable-stream v2 has no async iterator. Decode UTF-8 across chunk boundaries.
  /** @type {AsyncIterable<string>} */
  const input = new Readable().wrap(entry.nodeStream()).setEncoding('utf8');
  for await (const chunk of input) parser.write(chunk);
  parser.close();
}

/** @param {JSZip} archive */
async function worksheetPaths(archive) {
  /** @type {Map<string, string>} */
  const targets = new Map();
  const relationships = new SaxesParser({ xmlns: false });
  relationships.on('opentag', ({ name, attributes }) => {
    if (name === 'Relationship' && attributes.Id && attributes.Target) targets.set(attributes.Id, attributes.Target.trim());
  });
  await parsePart(archive, 'xl/_rels/workbook.xml.rels', relationships);

  // A sheet's id does not necessarily match the number in its filename.
  /** @type {Map<number, string>} */
  const paths = new Map();
  const workbook = new SaxesParser({ xmlns: false });
  workbook.on('opentag', ({ name, attributes }) => {
    const id = attributes['r:id'];
    if (name !== 'sheet' || !id) return;
    const target = targets.get(id);
    if (target) paths.set(Number(attributes.sheetId), target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  });
  await parsePart(archive, 'xl/workbook.xml', workbook);
  return paths;
}

/** @param {string} raw */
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

/** @param {string} raw */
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

/** @param {AddressedSheet} sheet @param {OriginalValues} originals */
function worksheetParser(sheet, originals) {
  const parser = new SaxesParser({ xmlns: false });
  let inSheetData = false;
  /** @type {Record<string, string> | undefined} */
  let cell;
  /** @type {string | undefined} */
  let value;
  parser.on('opentag', ({ name, attributes }) => {
    if (name === 'sheetData') inSheetData = true;
    if (inSheetData && name === 'c') cell = attributes;
    if (name === 'v' && cell && (!cell.t || cell.t === 'n' || cell.t === 'd')) value = '';
  });
  /** @param {string} text */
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
    if (!raw || !cell || (cell.t !== 'd' && !losesPrecision(raw))) return;
    if (!cell.r) throw new CatalogError('В книге Excel отсутствует адрес ячейки.');
    const target = sheet.findCell(cell.r);
    if (!target) throw new CatalogError('Не найдена ячейка листа Excel.');
    if (cell.t === 'd') originals.set(target, isoDate(raw));
    else if (!(target.value instanceof Date) && !(target.result instanceof Date)) originals.set(target, raw);
  });
  return parser;
}

// ExcelJS parses numeric cells and cached formula results as floats, including ISO
// dates (t="d"). Retain only values that need the original XML representation.
/** @param {Buffer} bytes @param {Worksheet[]} sheets */
export async function sourceValues(bytes, sheets) {
  const archive = await JSZip.loadAsync(bytes);
  const paths = await worksheetPaths(archive);
  /** @type {OriginalValues} */
  const originals = new WeakMap();
  for (const sheet of sheets) {
    const path = paths.get(sheet.id);
    if (!path) throw new CatalogError('В книге Excel отсутствует путь к листу.');
    await parsePart(archive, path, worksheetParser(/** @type {AddressedSheet} */ (sheet), originals));
  }
  return originals;
}
