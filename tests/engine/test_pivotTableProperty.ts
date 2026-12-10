// Pivot tables over generated sources (#1107): a pivot's cells equal the matching PIVOTBY (or GROUPBY)
// formula's answer written by hand, and every value cell it draws equals GETPIVOTDATA with its labels
// (a blank cell is #REF!). A source with no data row draws the empty pivot's shell instead (PIVOTBY keeps
// its own answer for zero rows), and one with no header row draws one error, no value cell, while
// GETPIVOTDATA answers #REF!. Rerun with PIVOT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculatedSheet, pivotSheets } from "./pivotWorkbook.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { PIVOT_FUNCTIONS } from "../../src/engine/pivotTables.ts";
import { emptyPivotShell } from "../../src/engine/pivotEmptyShell.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import { GRAND_TOTAL_LABEL, TOTAL_LABEL } from "../../src/engine/functions/groupByLabels.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";

const SEED = Number(process.env["PIVOT_SEED"] ?? Date.now() % 100000);
const RUNS = 40;
const MOST_ROWS = 12;
const FIELDS = ["Region", "Product", "Quarter", "Sales", "Qty"];
const KEYS = [
  ["East", "west", "West", "North"],
  ["A", "B", "a", 7],
  ["Q1", "Q2", "q2"],
];
const AMOUNTS: (string | number)[] = [1, 2.5, -3, 10, 0, "", "n/a"];
const ANCHOR = "B2";
const ANCHOR_AT = { row: 1, col: 1 };
const MOST_BLANK_ROWS = 3;

/** The source's rows: data under the header, the header alone, the header and blank rows (TRIMRANGE drops them), or nothing. */
type SourceKind = "rows" | "header only" | "header and blank rows" | "empty";
const SOURCE_KINDS: readonly SourceKind[] = ["rows", "rows", "rows", "rows", "header only", "header and blank rows", "empty"];

interface GeneratedPivot {
  kind: SourceKind;
  data: (string | number)[][];
  rows: string[];
  columns: string[];
  values: string[];
  aggregation: string;
}

/** The source's cells for `kind`. */
function sourceOf(kind: SourceKind, random: Random): (string | number)[][] {
  if (kind === "empty") return [];
  if (kind === "header only") return [FIELDS];
  if (kind === "header and blank rows") return [FIELDS, ...Array.from({ length: 1 + Math.floor(random() * MOST_BLANK_ROWS) }, () => FIELDS.map(() => ""))];
  const height = 1 + Math.floor(random() * MOST_ROWS);
  return [FIELDS, ...Array.from({ length: height }, () => [...KEYS.map((keys) => pick(random, keys)), pick(random, AMOUNTS), pick(random, AMOUNTS)])];
}

function generated(random: Random): GeneratedPivot {
  const kind = pick(random, SOURCE_KINDS);
  const data = sourceOf(kind, random);
  const twoRows = random() < 0.4;
  const columns = random() < 0.6 ? ["Quarter"] : [];
  const values = columns.length === 0 && random() < 0.5 ? ["Sales", "Qty"] : [pick(random, ["Sales", "Qty"])];
  return {
    kind,
    data,
    rows: twoRows ? ["Region", "Product"] : [pick(random, ["Region", "Product"])],
    columns,
    values,
    aggregation: pick(random, PIVOT_FUNCTIONS),
  };
}

const columnOf = (field: string): string => indexToColumn(FIELDS.indexOf(field));
const rangeOf = (fields: string[], height: number): string => fields.map((field) => `Data!${columnOf(field)}1:${columnOf(field)}${height}`).join(",");

/** The PIVOTBY or GROUPBY formula an analyst would write for the pivot, by hand. */
function handWritten(pivot: GeneratedPivot): string {
  const height = pivot.data.length;
  const rows = `HSTACK(${rangeOf(pivot.rows, height)})`;
  const values = `HSTACK(${rangeOf(pivot.values, height)})`;
  if (pivot.columns.length === 0) return `=GROUPBY(${rows},${values},${pivot.aggregation},3,${pivot.rows.length})`;
  return `=PIVOTBY(${rows},HSTACK(${rangeOf(pivot.columns, height)}),${values},${pivot.aggregation},3,${pivot.rows.length},,1)`;
}

/** The table the formula at the anchor drew, read from the calculated sheet until its blank edges. */
function drawnTable(sheet: CellValue[][]): CellValue[][] {
  const rows = sheet.slice(ANCHOR_AT.row).map((row) => row.slice(ANCHOR_AT.col));
  const height = rows.findIndex((row) => row.every((cell) => cell === "" || cell === null || cell === undefined));
  return height < 0 ? rows : rows.slice(0, height);
}

const isTotal = (label: CellValue | undefined): boolean => label === TOTAL_LABEL || label === GRAND_TOTAL_LABEL;
const literal = (value: CellValue | undefined): string => (typeof value === "number" ? String(value) : `"${String(value).replaceAll('"', '""')}"`);

/** Field/item pairs a drawn row's or column's labels give: each label that is no total and not blank. */
const pairsOf = (fields: string[], labels: (CellValue | undefined)[]): string[] =>
  isTotal(labels[0])
    ? []
    : fields.flatMap((field, index) => (labels[index] === "" || labels[index] === undefined ? [] : [`"${field}"`, literal(labels[index])]));

interface ValueCell {
  pairs: string[];
  dataField: string;
  shown: CellValue;
}

/** Every value cell of the drawn table, with the GETPIVOTDATA pairs its labels give. */
function valueCells(pivot: GeneratedPivot, table: CellValue[][]): ValueCell[] {
  const keyWidth = pivot.rows.length;
  const headerRows = pivot.columns.length === 0 ? 1 : 3;
  const columnLabel = (col: number): string[] => (pivot.columns.length === 0 ? [] : pairsOf(pivot.columns, [table[1]?.[col]]));
  return table.slice(headerRows).flatMap((row) =>
    row.slice(keyWidth).map((shown, offset) => ({
      pairs: [...pairsOf(pivot.rows, row.slice(0, keyWidth)), ...columnLabel(keyWidth + offset)],
      dataField: String(table[headerRows - 1]?.[keyWidth + offset]),
      shown,
    })),
  );
}

const shownAs = (value: CellValue | undefined): unknown => errorCodeOf(value) ?? (value === "" ? "#REF!" : value);

// GETPIVOTDATA adds a group's rows in source order, PIVOTBY group by group: VAR and STDEV can differ in the last place.
const SUMMATION_ORDER_TOLERANCE = 1e-12;

function assertReads(read: CellValue | undefined, shown: CellValue, label: string): void {
  if (typeof read === "number" && typeof shown === "number") assertRelativelyClose(read, shown, label, SUMMATION_ORDER_TOLERANCE);
  else assert.deepEqual(shownAs(read), shownAs(shown), label);
}

/** The table the pivot should draw: the hand-written formula's over data rows, the shell over none, the drawn error over no header. */
function expectedTable(pivot: GeneratedPivot, sheets: SheetData[], drawn: CellValue[][]): CellValue[][] {
  if (pivot.kind === "empty") return errorCodeOf(drawn[0]?.[0]) === null ? [["an error"]] : [[drawn[0]?.[0] ?? ""]];
  if (pivot.kind !== "rows") return emptyPivotShell(pivot).map((row) => row.map((cell) => (typeof cell === "string" ? cell : cell.field)));
  const byHand = { name: "Q", data: [[], [{ v: "" }, { v: handWritten(pivot) }]] };
  return drawnTable(calculatedSheet([...sheets, byHand], "Q"));
}

/** The cells to read with GETPIVOTDATA: every value cell drawn, or, over no header, the grand total, which is not there. */
function cellsToRead(pivot: GeneratedPivot, drawn: CellValue[][]): ValueCell[] {
  if (pivot.kind === "empty") return [{ pairs: [], dataField: pivot.values[0] ?? "", shown: "" }];
  return pivot.values.length > 1 && pivot.columns.length > 0 ? [] : valueCells(pivot, drawn);
}

const comparable = (table: CellValue[][]): unknown[][] => table.map((row) => row.map((cell) => errorCodeOf(cell) ?? cell));

describe(`pivot tables over generated sources (PIVOT_SEED=${SEED})`, () => {
  it("draw what the matching PIVOTBY formula answers (the empty shell over no data row), and GETPIVOTDATA reads every value cell they draw", () => {
    const random = seededRandom(SEED);
    Array.from({ length: RUNS }, () => generated(random)).forEach((pivot, run) => {
      const values = pivot.values.map((field) => ({ field, function: pivot.aggregation }));
      const sheets = pivotSheets({ data: pivot.data, pivots: [{ source: "Data!A1:E40", at: ANCHOR, rows: pivot.rows, columns: pivot.columns, values }] });
      const drawn = drawnTable(calculatedSheet(sheets, "P"));
      const label = `run ${run}: ${JSON.stringify(pivot)}`;
      assert.deepEqual(comparable(drawn), comparable(expectedTable(pivot, sheets, drawn)), label);
      const cells = cellsToRead(pivot, drawn);
      const reads = cells.map((cell) => ({ v: `=GETPIVOTDATA(${[literal(cell.dataField), `P!${ANCHOR}`, ...cell.pairs].join(",")})` }));
      const answered = calculatedSheet([...sheets, { name: "G", data: [reads] }], "G")[0] ?? [];
      cells.forEach((cell, index) => assertReads(answered[index], cell.shown, `${label}: ${reads[index]?.v}`));
    });
  });
});

describe("an empty pivot's shell", () => {
  it("names its fields as the source's header spells them, as the pivot does over data rows", () => {
    const pivots = [{ source: "Data!A1:E9", at: ANCHOR, rows: ["region"], columns: ["MONTH"], values: ["sales"] }];
    const header = ["Region", "Month", "Product", "Salesperson", "Sales"];
    const empty = drawnTable(calculatedSheet(pivotSheets({ data: [header], pivots }), "P"));
    assert.deepEqual(empty, [
      ["", "Month"],
      ["", TOTAL_LABEL],
      ["Region", "Sales"],
      [TOTAL_LABEL, ""],
    ]);
    const filled = drawnTable(calculatedSheet(pivotSheets({ data: [header, ["North", "March", "Meat", "Davolio", 1]], pivots }), "P"));
    assert.deepEqual(filled[2]?.slice(0, 2), empty[2]);
  });
});
