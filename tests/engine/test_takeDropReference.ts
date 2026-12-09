// TAKE and DROP of a reference answer the reference of the rectangle they keep: a function reading the
// reference itself (ISREF, ROW, CELL, AREAS, SHEET) sees it, and a counting function skips its blank
// cells as it skips a range's (tests/engine/fixtures/take-drop-reference-excel.json).
// The generated cases check each call against the reference it keeps, worked out here on its own;
// a failure prints the seed, rerun one with TAKE_DROP_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keptSpan, slicedBounds } from "../../src/engine/functions/sliceSpans.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("TAKE and DROP of a reference, against Excel's recorded answers", () => {
  recordedCases("take-drop-reference-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const bounds = { sheetPrefix: "", startRow: 2, endRow: 5, startCol: 1, endCol: 3 };

describe("keptSpan", () => {
  it("keeps the first or last cells for TAKE, all but them for DROP, a count truncated", () => {
    assert.deepEqual(keptSpan("take", 2, 4), [0, 2]);
    assert.deepEqual(keptSpan("take", -2.9, 4), [2, 4]);
    assert.deepEqual(keptSpan("drop", 1.9, 4), [1, 4]);
    assert.deepEqual(keptSpan("drop", -3, 4), [0, 1]);
  });

  it("keeps the whole line for a count left out or past the size, nothing for TAKE of 0 or DROP of all", () => {
    assert.deepEqual(keptSpan("take", undefined, 4), [0, 4]);
    assert.deepEqual(keptSpan("drop", undefined, 4), [0, 4]);
    assert.deepEqual(keptSpan("take", -9, 4), [0, 4]);
    assert.deepEqual(keptSpan("take", 0, 4), [0, 0]);
    assert.deepEqual(keptSpan("drop", 9, 4), [4, 4]);
    assert.deepEqual(keptSpan("drop", -0.5, 4), [0, 4]);
  });
});

describe("slicedBounds", () => {
  it("is the kept rectangle of the reference, its sheet kept", () => {
    assert.deepEqual(slicedBounds(bounds, "take", { rows: -1, columns: 2 }), { ...bounds, startRow: 5, endCol: 2 });
    assert.deepEqual(slicedBounds({ ...bounds, sheetPrefix: "S2!" }, "drop", { rows: 1, columns: undefined }), {
      ...bounds,
      sheetPrefix: "S2!",
      startRow: 3,
    });
  });

  it("is null when nothing is kept", () => {
    assert.equal(slicedBounds(bounds, "take", { rows: 0, columns: undefined }), null);
    assert.equal(slicedBounds(bounds, "drop", { rows: undefined, columns: -3 }), null);
    assert.equal(slicedBounds(bounds, "drop", { rows: 4, columns: 1 }), null);
  });
});

const GENERATED_CASES = 600;
const DEFAULT_SEED = 20261207;
const SEED = Number(process.env["TAKE_DROP_REFERENCE_SEED"] ?? DEFAULT_SEED);
const GRID_ROWS = 6;
const GRID_COLUMNS = 4;
const VALUES: StoredCellValue[] = ["", "", "", 1, -2, 0, "x", true, "=1/0", '=""', 4.5];
// null stands for a count left out.
const COUNTS = [null, 1, -1, 2, -2, 3, 9, -9, 1.7, -2.4];
const READERS = [
  "",
  "SORT",
  "ISREF",
  "ROW",
  "COLUMN",
  "ROWS",
  "COLUMNS",
  "AREAS",
  "SHEET",
  "COUNTA",
  "COUNTBLANK",
  "COUNT",
  "SUM",
  "AVERAGE",
  'CELL("address",',
];
// Read only of a one-cell rectangle: over several cells these answer element by element only for a range.
const ONE_CELL_READERS = ["ISBLANK", "ISNUMBER", "TYPE", "N"];
const LETTERS = "ABCD";

interface Area {
  top: number;
  left: number;
  height: number;
  width: number;
}

const areaText = ({ top, left, height, width }: Area): string => {
  const start = `${LETTERS[left]}${top}`;
  const end = `${LETTERS[left + width - 1]}${top + height - 1}`;
  return start === end ? start : `${start}:${end}`;
};

/** The [first, end) of a line of `size` kept, worked out from the documented rule, not the engine's. */
function keptOfLine(kind: "take" | "drop", count: number | undefined, size: number): [number, number] {
  if (count === undefined) return [0, size];
  const whole = Math.trunc(count);
  if (kind === "take") return whole >= 0 ? [0, Math.min(whole, size)] : [Math.max(size + whole, 0), size];
  return whole >= 0 ? [Math.min(whole, size), size] : [0, Math.max(size + whole, 0)];
}

interface Generated {
  call: string;
  kept: string | null;
}

const written = (count: number | undefined): string => (count === undefined ? "" : String(count));

function generatedCall(random: Random): Generated {
  const top = 1 + Math.floor(random() * GRID_ROWS);
  const left = Math.floor(random() * GRID_COLUMNS);
  const area = { top, left, height: 1 + Math.floor(random() * (GRID_ROWS - top + 1)), width: 1 + Math.floor(random() * (GRID_COLUMNS - left)) };
  const kind = pick(random, ["take", "drop"] as const);
  const [rows, columns] = [pick(random, COUNTS) ?? undefined, pick(random, COUNTS) ?? undefined];
  const call = `${kind.toUpperCase()}(${areaText(area)},${rows === undefined && kind === "take" ? "1" : written(rows)},${written(columns)})`;
  const [rowFirst, rowEnd] = keptOfLine(kind, rows === undefined && kind === "take" ? 1 : rows, area.height);
  const [colFirst, colEnd] = keptOfLine(kind, columns, area.width);
  const isEmpty = rowEnd <= rowFirst || colEnd <= colFirst;
  return { call, kept: isEmpty ? null : areaText({ top: top + rowFirst, left: left + colFirst, height: rowEnd - rowFirst, width: colEnd - colFirst }) };
}

/** Where formula `index` is written: below and right of the grid, each a block apart, so no spill meets another. */
const anchorOf = (index: number): { row: number; col: number } => ({ row: GRID_ROWS + index * GRID_ROWS, col: GRID_COLUMNS + index * GRID_COLUMNS });

/** The block each formula answers into (its spill, blank around it), the grid filled by `random`. */
function answers(formulas: string[], random: Random): CellValue[][][] {
  const size = { rows: GRID_ROWS * (formulas.length + 1), cols: GRID_COLUMNS * (formulas.length + 1) };
  const data = Array.from({ length: size.rows }, () => Array.from({ length: size.cols }, (): { v: StoredCellValue } => ({ v: "" })));
  data.slice(0, GRID_ROWS).forEach((row) => row.slice(0, GRID_COLUMNS).forEach((cell) => (cell.v = pick(random, VALUES))));
  formulas.forEach((formula, index) => {
    const cell = data[anchorOf(index).row]?.[anchorOf(index).col];
    if (cell) cell.v = formula;
  });
  const calculated = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }])[0]?.data ?? [];
  return formulas.map((_, index) =>
    calculated.slice(anchorOf(index).row, anchorOf(index).row + GRID_ROWS).map((row) => row.slice(anchorOf(index).col, anchorOf(index).col + GRID_COLUMNS)),
  );
}

function readOf(reader: string, argument: string): string {
  if (reader === "") return `=${argument}`;
  return reader.endsWith(",") ? `=${reader}${argument})` : `=${reader}(${argument})`;
}

describe("generated TAKE and DROP of a reference", () => {
  it("reads as the reference of the rectangle kept, wherever a reference is read", () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }, () => generatedCall(random)).forEach(({ call, kept }) => {
      if (kept === null) return assert.equal(answers([`=ISREF(${call})`], random)[0]?.[0]?.[0], false, `seed ${SEED}: ${call}`);
      const reader = pick(random, kept.includes(":") ? READERS : [...READERS, ...ONE_CELL_READERS]);
      const [throughCall, direct] = answers([readOf(reader, call), readOf(reader, kept)], random);
      assert.deepEqual(throughCall, direct, `seed ${SEED}: ${readOf(reader, call)} against ${readOf(reader, kept)}`);
    });
  });
});
