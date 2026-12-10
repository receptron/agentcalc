// A function per pivot value field (#1180). A pivot whose value fields take different functions is drawn
// by one PIVOTBY given every function, its diagonal kept: each field's columns must equal those of the
// pivot whose every field takes that field's function, and GETPIVOTDATA must read each field by its own
// function. Rerun with PIVOT_FUNCTIONS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculatedSheet, pivotSheets } from "./pivotWorkbook.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { PIVOT_FUNCTIONS, type PivotFunction } from "../../src/engine/pivotTables.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valueFieldCaption } from "../../src/engine/functions/getPivotDataMath.ts";

const SEED = Number(process.env["PIVOT_FUNCTIONS_SEED"] ?? Date.now() % 100000);
const RUNS = 30;
const MOST_ROWS = 10;
// A source with headers alone: PIVOTBY then folds its column key rows.
const NO_ROWS_CHANCE = 0.15;
const HEADER = ["Region", "Product", "Quarter", "Sales", "Qty"];
const KEYS: (string | number)[][] = [
  ["East", "West", "west"],
  ["A", "B", 7],
  ["Q1", "Q2"],
];
const AMOUNTS: (string | number)[] = [1, 2.5, -3, 10, 0, "", "n/a"];
const BLOCK_ROWS = 30;
const BLOCK_COLS = 60;
const AT = { row: 1, col: 1 };

interface MixedPivot {
  data: (string | number)[][];
  rows: string[];
  columns: string[];
  values: string[];
  functions: PivotFunction[];
}

/** Value fields and functions that do not all agree; a field taken twice takes two different functions. */
function mixedValues(random: Random): Pick<MixedPivot, "values" | "functions"> {
  const values = pick(random, [
    ["Sales", "Qty"],
    ["Qty", "Sales", "Qty"],
    ["Sales", "Sales"],
  ]);
  const functions = values.map((_, index) => PIVOT_FUNCTIONS[(Math.floor(random() * PIVOT_FUNCTIONS.length) + index) % PIVOT_FUNCTIONS.length] ?? "SUM");
  return new Set(functions).size === values.length ? { values, functions } : mixedValues(random);
}

function generated(random: Random): MixedPivot {
  const height = random() < NO_ROWS_CHANCE ? 0 : 1 + Math.floor(random() * MOST_ROWS);
  const body = Array.from({ length: height }, () => [...KEYS.map((keys) => pick(random, keys)), pick(random, AMOUNTS), pick(random, AMOUNTS)]);
  const rows = pick(random, [["Region"], ["Region", "Product"], ["Product"]]);
  const columns = pick(random, [[], ["Quarter"], rows.includes("Product") ? ["Quarter"] : ["Quarter", "Product"]]);
  return { data: [HEADER, ...body], rows, columns, ...mixedValues(random) };
}

const pivotEntry = (pivot: MixedPivot, functions: readonly PivotFunction[]): Record<string, unknown> => ({
  source: "Data!A1:E40",
  at: "B2",
  rows: pivot.rows,
  columns: pivot.columns,
  values: pivot.values.map((field, index) => ({ field, function: functions[index] })),
});

/** A block of sheet P from the anchor, big enough for any generated pivot. */
function drawn(pivot: MixedPivot, functions: readonly PivotFunction[]): CellValue[][] {
  const sheet = calculatedSheet(pivotSheets({ data: pivot.data, pivots: [pivotEntry(pivot, functions)] }), "P");
  return Array.from({ length: BLOCK_ROWS }, (_row, row) => Array.from({ length: BLOCK_COLS }, (_col, col) => sheet[AT.row + row]?.[AT.col + col] ?? null));
}

/** Column `col` of a block. */
const columnAt = (block: CellValue[][], col: number): CellValue[] => block.map((row) => row[col] ?? null);

/** Which value field a drawn column holds (by its place among the value fields), or null for a key column. */
const fieldOfColumn = (pivot: MixedPivot, col: number): number | null => (col < pivot.rows.length ? null : (col - pivot.rows.length) % pivot.values.length);

/** GETPIVOTDATA formulas over every caption, alone and with the first row field's first item. */
function getPivotDataCalls(pivot: MixedPivot, functions: readonly PivotFunction[]): string[] {
  const captions = pivot.values.map((field, index) => `"${valueFieldCaption(field, functions[index] ?? "SUM")}"`);
  const first = `"${pivot.rows[0]}",${JSON.stringify(pivot.data[1]?.[HEADER.indexOf(pivot.rows[0] ?? "")])}`;
  return captions.flatMap((caption) => [`=GETPIVOTDATA(${caption},P!B2)`, `=GETPIVOTDATA(${caption},P!B2,${first})`]);
}

/** What the formulas answer over the pivot drawn with `functions`, on a sheet G beside it. */
function answers(pivot: MixedPivot, functions: readonly PivotFunction[], formulas: string[]): CellValue[] {
  const sheets = pivotSheets({ data: pivot.data, pivots: [pivotEntry(pivot, functions)] });
  return calculatedSheet([...sheets, { name: "G", data: [formulas.map((v) => ({ v }))] }], "G")[0] ?? [];
}

describe(`pivot value fields with their own functions (PIVOT_FUNCTIONS_SEED=${SEED})`, () => {
  const random = seededRandom(SEED);
  const pivots = Array.from({ length: RUNS }, () => generated(random));
  it("draw each field's columns as the pivot whose every field takes that field's function", () => {
    pivots.forEach((pivot, run) => {
      const mixed = drawn(pivot, pivot.functions);
      const alike = pivot.functions.map((each) =>
        drawn(
          pivot,
          pivot.functions.map(() => each),
        ),
      );
      const hasRows = pivot.data.length > 1;
      assert.notDeepEqual(
        hasRows ? columnAt(mixed, pivot.rows.length) : [],
        Array.from({ length: BLOCK_ROWS }, () => null),
        `run ${run}: nothing drawn`,
      );
      Array.from({ length: BLOCK_COLS }, (_col, col) => col).forEach((col) => {
        const field = fieldOfColumn(pivot, col) ?? 0;
        assert.deepEqual(columnAt(mixed, col), columnAt(alike[field] ?? [], col), `run ${run} column ${col}: ${JSON.stringify(pivot)}`);
      });
    });
  });
  it("are read by GETPIVOTDATA with each field's own function, as the pivot of that function alone answers", () => {
    pivots.forEach((pivot, run) => {
      const calls = getPivotDataCalls(pivot, pivot.functions);
      const read = answers(pivot, pivot.functions, calls);
      pivot.functions.forEach((each, index) => {
        const alone = answers(
          pivot,
          pivot.functions.map(() => each),
          calls,
        );
        const own = [2 * index, 2 * index + 1];
        own.forEach((call) => assert.deepEqual(read[call], alone[call], `run ${run}: ${calls[call]} ${JSON.stringify(pivot)}`));
      });
    });
  });
});

describe("pivot value fields with their own functions — a worked case", () => {
  it("draws Sum of Sales beside Average of Qty under each quarter and in the grand-total columns", () => {
    const data = [HEADER, ["East", "A", "Q1", 10, 2], ["East", "B", "Q2", 20, 4], ["West", "A", "Q1", 30, 6], ["East", "A", "Q1", 5, 8]];
    const pivot: MixedPivot = { data, rows: ["Region"], columns: ["Quarter"], values: ["Sales", "Qty"], functions: ["SUM", "AVERAGE"] };
    const block = drawn(pivot, pivot.functions)
      .slice(0, 6)
      .map((row) => row.slice(0, 7));
    assert.deepEqual(block, [
      ["", "Quarter", "", "", "", "", ""],
      ["", "Q1", "Q1", "Q2", "Q2", "合計", "合計"],
      ["Region", "Sales", "Qty", "Sales", "Qty", "Sales", "Qty"],
      ["East", 15, 5, 20, 4, 35, 14 / 3],
      ["West", 30, 6, "", "", 30, 6],
      ["合計", 45, 16 / 3, 20, 4, 65, 5],
    ]);
  });
});
