// A formula calculated early, before a table it reads past had spilled, answers from that table in the
// end (#514). The generated check: outside a reported loop, every formula answers what it gives over
// the final values of the cells it reads. Rerun with FIXED_POINT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CalculatedSheet, CellValue, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number;

const sheetOf = (name: string, rows: readonly (readonly Written[])[]): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });

const calculated = (sheets: readonly SheetData[]): CalculatedSheet[] => new SpreadsheetEngine().calculateWorkbook([...sheets]);

describe("a formula calculated early that read past a table not spilled yet", () => {
  it("answers from that table once it spills, on one sheet", () => {
    const [sheet] = calculated([
      sheetOf("S", [
        ["=C3", "=SEQUENCE(A1+3)", ""],
        ["", "", "=INDEX(B2,1)"],
        ["", "", 5],
      ]),
    ]);
    assert.equal(sheet?.data[1]?.[2], 2);
    assert.equal(sheet?.circularLoops, undefined);
  });

  it("answers from that table once it spills, across sheets in either order", () => {
    const reader = sheetOf("S", [["=T!C3"]]);
    const tables = sheetOf("T", [
      ["", "=SEQUENCE(S!A1+3)", ""],
      ["", "", "=INDEX(B2,1)"],
      ["", "", 5],
    ]);
    [
      [reader, tables],
      [tables, reader],
    ].forEach((order) => {
      const answers = calculated(order);
      const tableSheet = answers.find(({ name }) => name === "T");
      assert.equal(tableSheet?.data[1]?.[2], 2, order.map(({ name }) => name).join(","));
      assert.equal(tableSheet?.circularLoops, undefined);
    });
  });

  it("still finds a loop through the table that waits", () => {
    const [sheet] = calculated([
      sheetOf("S", [
        ["=C2", "=SEQUENCE(A1+3)", ""],
        ["", "", "=INDEX(B2,1)"],
      ]),
    ]);
    assert.equal(sheet?.data[1]?.[2], "#REF!");
    assert.ok(sheet?.circularLoops?.length);
  });
});

// Workbooks of chains and tables on a small grid, on one sheet or split over two at the same places.
const COLUMNS = ["A", "B", "C", "D", "E"];
const ROWS = 6;
const SHEET_NAMES = ["P", "Q"];
const FORMULA_SHARE = 0.45;
const CONSTANT_SHARE = 0.2;
const MAX_CONSTANT = 9;

interface Place {
  row: number;
  col: number;
  sheet: number;
}

const placeName = ({ row, col }: Place): string => `${COLUMNS[col]}${row + 1}`;

const referenceTo = (to: Place, from: Place, split: boolean): string =>
  `${split && to.sheet !== from.sheet ? `${SHEET_NAMES[to.sheet]}!` : ""}${placeName(to)}`;

const FORMULAS: ((ref: string, random: Random) => string)[] = [
  (ref, random) => `=SEQUENCE(${1 + Math.floor(random() * 3)}+0*${ref})`,
  (ref) => `=INDEX(${ref},1)`,
  (ref) => `=${ref}+1`,
  (ref) => `=SUM(${ref},2)`,
];

const randomPlace = (random: Random): Place => ({
  row: Math.floor(random() * ROWS),
  col: Math.floor(random() * COLUMNS.length),
  sheet: Math.floor(random() * SHEET_NAMES.length),
});

/** What is written at a place: a formula reading another place, a number, or nothing. */
type Entry = { kind: "formula"; target: Place; make: (ref: string) => string } | { kind: "number"; value: number } | { kind: "empty" };

const randomEntry = (random: Random): Entry => {
  const roll = random();
  if (roll < FORMULA_SHARE) {
    const formula = pick(random, FORMULAS);
    const seed = random();
    return { kind: "formula", target: randomPlace(random), make: (ref) => formula(ref, () => seed) };
  }
  return roll < FORMULA_SHARE + CONSTANT_SHARE ? { kind: "number", value: Math.floor(random() * MAX_CONSTANT) } : { kind: "empty" };
};

interface Workbook {
  /** Entries by sheet, row and column: the same places split over two sheets or on one. */
  entries: Entry[][][];
}

const generatedWorkbook = (random: Random): Workbook => ({
  entries: SHEET_NAMES.map(() => Array.from({ length: ROWS }, () => COLUMNS.map(() => randomEntry(random)))),
});

const writtenAt = (entry: Entry, at: Place, split: boolean): Written => {
  if (entry.kind === "formula") return entry.make(referenceTo(split ? entry.target : { ...entry.target, sheet: 0 }, at, split));
  return entry.kind === "number" ? entry.value : "";
};

/** The workbook as sheets: split over both sheets, or the first sheet's places alone on one. */
const sheetsOf = ({ entries }: Workbook, split: boolean): SheetData[] =>
  (split ? entries : entries.slice(0, 1)).map((rows, sheet) =>
    sheetOf(
      SHEET_NAMES[sheet] ?? "P",
      rows.map((cells, row) => cells.map((entry, col) => writtenAt(entry, { row, col, sheet }, split))),
    ),
  );

// Checking one formula: every other cell is written as its final value, the formula's own table
// cleared, and the formula calculated alone over them.
const isFormula = (written: unknown): written is string => typeof written === "string" && written.startsWith("=");

const asConstant = (value: CellValue): Written => {
  if (typeof value === "number" || typeof value === "string") return typeof value === "string" && value.startsWith("#") ? `=${value}` : value;
  if (typeof value === "boolean") return value ? "=TRUE" : "=FALSE";
  return "";
};

const valueAt = (sheet: CalculatedSheet | undefined, row: number, col: number): CellValue => sheet?.data[row]?.[col] ?? "";

/** The cells a formula's table spilled into: below it in its column, written empty and holding a value. */
const ownTable = (input: SheetData, output: CalculatedSheet | undefined, at: Place): number[] => {
  const isSpilled = (row: number): boolean => (input.data[row]?.[at.col]?.v ?? "") === "" && valueAt(output, row, at.col) !== "";
  const below = Array.from({ length: Math.max(0, (output?.data.length ?? 0) - at.row - 1) }, (_, offset) => at.row + 1 + offset);
  const firstNot = below.findIndex((row) => !isSpilled(row));
  return firstNot === -1 ? below : below.slice(0, firstNot);
};

const recalculatedAlone = (inputs: readonly SheetData[], outputs: readonly CalculatedSheet[], at: Place, table: readonly number[]): CalculatedSheet[] => {
  const height = Math.max(...outputs.map(({ data }) => data.length), ROWS);
  const sheets = inputs.map((input, sheet) => {
    const rows = Array.from({ length: height }, (_, row) =>
      COLUMNS.map((_column, col) => {
        if (sheet !== at.sheet) return asConstant(valueAt(outputs[sheet], row, col));
        if (row === at.row && col === at.col) return String(input.data[row]?.[col]?.v ?? "");
        return col === at.col && table.includes(row) ? "" : asConstant(valueAt(outputs[sheet], row, col));
      }),
    );
    return sheetOf(input.name, rows);
  });
  return calculated(sheets);
};

const inLoop = (output: CalculatedSheet | undefined, at: Place): boolean =>
  (output?.circularLoops ?? []).some((loop) => loop.some(({ row, col }) => row === at.row && col === at.col));

/** The formula places whose answer, or whose table, differs from the formula calculated alone over the final values. */
const unsettledFormulas = (inputs: readonly SheetData[], outputs: readonly CalculatedSheet[]): string[] =>
  inputs.flatMap((input, sheet) =>
    input.data.flatMap((cells, row) =>
      cells.flatMap((cell, col) => {
        const at = { row, col, sheet };
        if (!isFormula(cell.v) || inLoop(outputs[sheet], at)) return [];
        const table = ownTable(input, outputs[sheet], at);
        const alone = recalculatedAlone(inputs, outputs, at, table)[sheet];
        const same = [row, ...table].every((tableRow) => valueAt(alone, tableRow, col) === valueAt(outputs[sheet], tableRow, col));
        return same ? [] : [`${input.name}!${placeName(at)}`];
      }),
    ),
  );

const describeWorkbook = (sheets: readonly SheetData[]): string =>
  JSON.stringify(sheets.map(({ name, data }) => [name, data.map((row) => row.map((cell) => cell.v))]));

const baseSeed = Number(process.env.FIXED_POINT_SEED ?? Date.now() % 1_000_000);
const WORKBOOKS = 120;

describe(`generated workbooks of chains and tables (seed ${baseSeed})`, () => {
  [false, true].forEach((split) => {
    it(`answer every formula outside a loop as it reads the final values, ${split ? "split over two sheets" : "on one sheet"}`, () => {
      const random = seededRandom(baseSeed);
      Array.from({ length: WORKBOOKS }).forEach(() => {
        const inputs = sheetsOf(generatedWorkbook(random), split);
        const outputs = calculated(inputs);
        assert.deepEqual(unsettledFormulas(inputs, outputs), [], `seed ${baseSeed}: ${describeWorkbook(inputs)}`);
      });
    });
  });
});
