// Formulas over Excel tables: each structured reference answers what the A1 reference it stands for answers.
// The generated check builds tables of random size and place, with and without a totals row, and compares every kind of
// structured reference with the A1 reference the test works out from the table's corners itself. Rerun with
// TABLE_FORMULA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateSheet, type SheetData } from "../../src/engine/index.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TABLE_FORMULA_SEED"] ?? Date.now() % 1_000_000);
const WORKBOOKS = 40;
const MAX_OFFSET = 4;
const MAX_COLUMNS = 5;
const MAX_DATA_ROWS = 6;
const MAX_VALUE = 100;
// Each reference is checked by its sum and its shape in one number: rows by this, columns by its square.
const SHAPE_SCALE = 1000;

interface Cell {
  v: string | number;
}

/** A generated table: where it is, its columns, and whether it has a totals row. */
interface Shape {
  top: number;
  left: number;
  columns: string[];
  dataRows: number;
  totals: boolean;
}

const a1 = (row: number, col: number): string => `${indexToColumn(col)}${row + 1}`;
const area = (rows: [number, number], cols: [number, number]): string => `${a1(rows[0], cols[0])}:${a1(rows[1], cols[1])}`;

function shapeOf(random: Random): Shape {
  const count = 1 + Math.floor(random() * MAX_COLUMNS);
  const columns = Array.from({ length: count }, (_, index) => pick(random, ["Amount", "Q 1", "Price", "Units", "Net"]) + String(index));
  return {
    top: Math.floor(random() * MAX_OFFSET),
    left: Math.floor(random() * MAX_OFFSET),
    columns,
    dataRows: 1 + Math.floor(random() * MAX_DATA_ROWS),
    totals: random() < 0.5,
  };
}

/** The sheet holding `shape` as table T, numbers in its data and totals rows. */
function sheetOf(shape: Shape, random: Random): SheetData {
  const lastRow = shape.top + shape.dataRows + (shape.totals ? 1 : 0);
  const data: Cell[][] = Array.from({ length: lastRow + 1 }, (_, row) =>
    Array.from({ length: shape.left + shape.columns.length }, (__, col) => {
      if (col < shape.left || row < shape.top) return { v: "" };
      return row === shape.top ? { v: shape.columns[col - shape.left] ?? "" } : { v: Math.floor(random() * MAX_VALUE) };
    }),
  );
  const range = `${a1(shape.top, shape.left)}:${a1(lastRow, shape.left + shape.columns.length - 1)}`;
  return { name: "Data", data, tables: [{ name: "T", range, totalsRow: shape.totals }] };
}

/** A structured reference to `shape`, and the A1 reference (or error) the test expects for a formula on `row`. */
function referenceOf(shape: Shape, random: Random, row: number): [string, string] {
  const [firstData, lastData] = [shape.top + 1, shape.top + shape.dataRows];
  const totalsRow = shape.totals ? lastData + 1 : null;
  const last = totalsRow ?? lastData;
  const index = Math.floor(random() * shape.columns.length);
  const other = Math.floor(random() * shape.columns.length);
  const [name, otherName] = [shape.columns[index] ?? "", shape.columns[other] ?? ""];
  const one: [number, number] = [shape.left + index, shape.left + index];
  const span: [number, number] = [shape.left + Math.min(index, other), shape.left + Math.max(index, other)];
  const every: [number, number] = [shape.left, shape.left + shape.columns.length - 1];
  const onRow = row >= firstData && row <= lastData;
  const kinds: [string, string][] = [
    [`T[[${name}]]`, area([firstData, lastData], one)],
    [`T[[${name}]:[${otherName}]]`, area([firstData, lastData], span)],
    ["T", area([firstData, lastData], every)],
    ["T[#All]", area([shape.top, last], every)],
    ["T[#Headers]", area([shape.top, shape.top], every)],
    [`T[[#Headers],[#Data],[${name}]]`, area([shape.top, lastData], one)],
    [`T[[#Data],[#Totals],[${name}]:[${otherName}]]`, area([firstData, last], span)],
    ["T[#Totals]", totalsRow === null ? "#REF!" : area([totalsRow, totalsRow], every)],
    [`T[@[${name}]]`, onRow ? area([row, row], one) : "#VALUE!"],
    ["T[@]", onRow ? area([row, row], every) : "#VALUE!"],
  ];
  return pick(random, kinds);
}

const probe = (reference: string): string => `=SUM(${reference})+ROWS(${reference})*${SHAPE_SCALE}+COLUMNS(${reference})*${SHAPE_SCALE * SHAPE_SCALE}`;

/** The answers of `formulas`, written down the column right of the table from its top row. */
function answers(sheet: SheetData, shape: Shape, formulas: string[]): unknown[] {
  const col = shape.left + shape.columns.length + 1;
  const data = sheet.data.map((cells) => [...cells]);
  formulas.forEach((formula, row) => {
    const cells = data[row] ?? [];
    cells[col] = { v: formula };
    data[row] = cells;
  });
  const calculated = calculateSheet({ ...sheet, data: data.map((cells) => Array.from(cells, (cell) => cell ?? { v: "" })) }).data;
  return formulas.map((_, row) => calculated[row]?.[col]);
}

describe("a structured reference in a formula", () => {
  it(`answers what its A1 reference answers, over generated tables (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: WORKBOOKS }).forEach(() => {
      const shape = shapeOf(random);
      const sheet = sheetOf(shape, random);
      const rows = shape.top + shape.dataRows + 2;
      const pairs = Array.from({ length: rows }, (_, row) => referenceOf(shape, random, row));
      const structured = answers(
        sheet,
        shape,
        pairs.map(([reference]) => probe(reference)),
      );
      const written = answers(
        sheet,
        shape,
        pairs.map(([, expected]) => (expected.startsWith("#") ? `=${expected}` : probe(expected))),
      );
      assert.deepEqual(structured, written, `seed ${SEED}: ${JSON.stringify(pairs)}`);
    });
  });

  it("reads the table by its own rows: a running total, a row's share, and the totals row", () => {
    const sheet: SheetData = {
      name: "Sales",
      tables: [{ name: "Sales", range: "A1:C4", totalsRow: true }],
      data: [
        [{ v: "Region" }, { v: "Amount" }, { v: "Share" }],
        [{ v: "East" }, { v: 10 }, { v: "=[@Amount]/SUM([Amount])" }],
        [{ v: "West" }, { v: 30 }, { v: "=Sales[@Amount]/SUM(Sales[Amount])" }],
        [{ v: "Total" }, { v: "=SUBTOTAL(109,Sales[Amount])" }, { v: "=SUM(Sales[Share])" }],
        [{ v: "=Sales[[#Totals],[Amount]]" }, { v: "=COUNTA(Sales[#Headers])" }, { v: "=INDEX(Sales[#All],1,2)" }],
      ],
    };
    assert.deepEqual(calculateSheet(sheet).data, [
      ["Region", "Amount", "Share"],
      ["East", 10, 0.25],
      ["West", 30, 0.75],
      ["Total", 40, 1],
      [40, 3, "Amount"],
    ]);
  });

  it("reaches a table on another sheet in any case, and answers #VALUE! for this row there", () => {
    const table: SheetData = { name: "My Data", tables: [{ name: "Units", range: "A1:A3" }], data: [[{ v: "Qty" }], [{ v: 2 }], [{ v: 5 }]] };
    const report: SheetData = { name: "Report", data: [[{ v: "=SUM(Units[Qty])" }, { v: "=Units[@Qty]" }, { v: "=MAX(units[QTY])" }]] };
    assert.deepEqual(calculateSheet(report, [table, report]).data, [[7, "#VALUE!", 5]]);
  });
});

describe("a structured reference in a formula", () => {
  it("is #REF! for a column the table does not have, and leaves a workbook without tables as it was", () => {
    const sheet: SheetData = {
      name: "S",
      tables: [{ name: "T", range: "A1:A2" }],
      data: [
        [{ v: "x" }, { v: "=SUM(T[y])" }],
        [{ v: 1 }, { v: "=T[[x]]+1" }],
      ],
    };
    assert.deepEqual(calculateSheet(sheet).data, [
      ["x", "#REF!"],
      [1, 2],
    ]);
    assert.equal(calculateSheet({ name: "S", data: [[{ v: "=SUM(T[y])" }]] }).data[0]?.[0], "#NAME?");
  });
});
