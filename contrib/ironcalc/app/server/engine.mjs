// The IronCalc engine in Node, and the edits the CLI can make with it.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const wasmDir = path.dirname(require.resolve('@ironcalc/wasm'));
const ic = await import(path.join(wasmDir, 'wasm.js'));
await ic.default({ module_or_path: fs.readFileSync(path.join(wasmDir, 'wasm_bg.wasm')) });

export const { Model } = ic;

/** A new workbook with one empty sheet. */
export const newModel = (name) => new Model(name, 'en', 'UTC', 'en');

/** A workbook from IronCalc's own bytes. */
export const modelFromBytes = (bytes) => Model.fromBytes(bytes, 'en');

/** Whether a send-queue flush holds any edits (an empty one is one byte). */
export const hasDiffs = (diffs) => diffs.length > 1;

export const colName = (c) => ic.columnNameFromNumber(c);

const colNumber = (letters) => [...letters.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** The 0-based sheet index of a name, or the selected sheet. */
export const sheetIndex = (model, name) => {
  if (name == null || name === '') return model.getSelectedSheet();
  const i = model.getWorksheetsProperties().findIndex((s) => s.name === name);
  if (i < 0) throw new Error(`no sheet named ${JSON.stringify(name)}`);
  return i;
};

/** `Sheet!A1:B2` or `A1` as a 1-based IronCalc area. */
export const parseRange = (model, ref) => {
  const bang = ref.lastIndexOf('!');
  const sheetName = bang < 0 ? null : ref.slice(0, bang).replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
  const [a, b = a] = ref.slice(bang + 1).split(':').map((cell) => {
    const m = /^\$?([A-Za-z]{1,3})\$?([0-9]+)$/.exec(cell);
    if (!m) throw new Error(`not a cell reference: ${JSON.stringify(cell)}`);
    return { row: Number(m[2]), column: colNumber(m[1]) };
  });
  return {
    sheet: sheetIndex(model, sheetName),
    row: Math.min(a.row, b.row),
    column: Math.min(a.column, b.column),
    height: Math.abs(b.row - a.row) + 1,
    width: Math.abs(b.column - a.column) + 1,
  };
};

const MAX_SCAN_ROWS = 10000;

/** The smallest A1-anchored area holding every non-empty cell of a sheet. */
export const usedArea = (model, sheet) => {
  let height = 0, width = 0;
  for (let row = 1; row <= MAX_SCAN_ROWS; row++) {
    const cols = model.getColumnsWithData(sheet, row);
    if (cols.length) { height = row; width = Math.max(width, cols[cols.length - 1]); }
  }
  return { sheet, row: 1, column: 1, height, width };
};

const a1 = (area) => {
  const tl = `${colName(area.column)}${area.row}`;
  const br = `${colName(area.column + area.width - 1)}${area.row + area.height - 1}`;
  return tl === br ? tl : `${tl}:${br}`;
};

/** Values (as displayed) and inputs of an area, as rows. */
export const read = (model, ref) => {
  const area = ref ? parseRange(model, ref) : usedArea(model, model.getSelectedSheet());
  const grid = (fn) => Array.from({ length: area.height }, (_, r) =>
    Array.from({ length: area.width }, (_, c) => fn(area.sheet, area.row + r, area.column + c)));
  return {
    sheet: model.getWorksheetsProperties()[area.sheet].name,
    range: area.height && area.width ? a1(area) : null,
    values: grid((s, r, c) => model.getFormattedCellValue(s, r, c)),
    inputs: grid((s, r, c) => model.getCellContent(s, r, c)),
  };
};

/** Every sheet's name and used range. */
export const sheets = (model) => model.getWorksheetsProperties().map((p, i) => {
  const area = usedArea(model, i);
  return { name: p.name, range: area.height ? a1(area) : null };
});

/**
 * Applies the CLI's edits. Each op is one of:
 *   { op: 'set', range, values: [[...]] }      top-left anchored, '=' starts a formula
 *   { op: 'clear', range }                      contents only
 *   { op: 'style', range, path, value }         e.g. font.b true, num_fmt "$#,##0.00"
 *   { op: 'addSheet', name } / { op: 'renameSheet', sheet, name } / { op: 'deleteSheet', sheet }
 *   { op: 'width', range, value } (columns, px) / { op: 'freeze', sheet, rows, columns }
 */
export const applyOps = (model, ops) => {
  // Else every setUserInput recalculates the whole workbook.
  model.pauseEvaluation();
  try {
    applyEach(model, ops);
  } finally {
    model.resumeEvaluation();
  }
  model.evaluate();
};

const applyEach = (model, ops) => {
  for (const op of ops) {
    switch (op.op) {
      case 'set': {
        const { sheet, row, column } = parseRange(model, op.range);
        op.values.forEach((line, r) => line.forEach((v, c) =>
          model.setUserInput(sheet, row + r, column + c, v == null ? '' : String(v))));
        break;
      }
      case 'clear': {
        const a = parseRange(model, op.range);
        model.rangeClearContents(a.sheet, a.row, a.column, a.row + a.height - 1, a.column + a.width - 1);
        break;
      }
      case 'style': model.updateRangeStyle(parseRange(model, op.range), op.path, String(op.value)); break;
      case 'addSheet': {
        model.newSheet();
        if (op.name) model.renameSheet(model.getWorksheetsProperties().length - 1, op.name);
        break;
      }
      case 'renameSheet': model.renameSheet(sheetIndex(model, op.sheet), op.name); break;
      case 'deleteSheet': model.deleteSheet(sheetIndex(model, op.sheet)); break;
      case 'width': {
        const a = parseRange(model, op.range);
        model.setColumnsWidth(a.sheet, a.column, a.column + a.width - 1, Number(op.value));
        break;
      }
      case 'freeze': {
        const s = sheetIndex(model, op.sheet);
        if (op.rows != null) model.setFrozenRowsCount(s, Number(op.rows));
        if (op.columns != null) model.setFrozenColumnsCount(s, Number(op.columns));
        break;
      }
      default: throw new Error(`unknown op ${JSON.stringify(op.op)}`);
    }
  }
};

/** How many cells an op list writes. */
export const cellCount = (ops) =>
  ops.reduce((n, op) => n + (op.op === 'set' && Array.isArray(op.values) ? op.values.flat().length : 0), 0);
