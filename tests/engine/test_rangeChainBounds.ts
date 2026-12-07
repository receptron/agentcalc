// A chain of range operators over references is its bounding rectangle, as Excel's left-to-right `:` joins two
// references into the smallest rectangle holding both; across two sheets, or after a span of sheets, it is
// #VALUE!. Generated chains answer as their rectangle written out, time-bound; rerun one seed with
// RANGE_CHAIN_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withRangeChainsBounded, type ChainSheets } from "../../src/engine/rangeChainBounds.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { seededRandom } from "./seededRandom.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { generatedChain } from "./rangeChainGenerator.ts";

const SHEETS: ChainSheets = { own: "Sheet1", isSheetName: (name) => ["sheet1", "sheet2", "sheet3", "my s"].includes(name.toLowerCase()) };
const bounded = (body: string, sheets: ChainSheets = SHEETS): string => withRangeChainsBounded(body, sheets);

describe("withRangeChainsBounded", () => {
  it("writes a chain of cells and areas as its bounding rectangle", () => {
    const cases: Record<string, string> = {
      "SUM(A1:C3:E5)": "SUM(A1:E5)",
      "E5:C3:A1": "A1:E5",
      "$A$1:B2:$C3": "A1:C3",
      "A1:B2:C3:D4+1": "A1:D4+1",
      "SUM(A1:B2:C3,D1:E2:F3)": "SUM(A1:C3,D1:F3)",
      "a1:b2:c3": "A1:C3",
    };
    Object.entries(cases).forEach(([body, written]) => assert.equal(bounded(body), written, body));
  });

  it("keeps a whole column or row spanning its axis, so the rectangle stays a whole reference", () => {
    const cases: Record<string, string> = {
      "COLUMNS(A:C:E:G)": "COLUMNS(A:G)",
      "G:E:C:A": "A:G",
      "H:H:E:E": "E:H",
      "1:3:5:7": "1:7",
      "A:C:E1": "A:E",
      "1:3:E5": "1:5",
      "A:A:B2": "A:B",
      "A:C:1:3": "A:XFD",
      "$A:C:E$1": "A:E",
    };
    Object.entries(cases).forEach(([body, written]) => assert.equal(bounded(body), written, body));
  });

  it("is on the sheet a chain names: its own sheet on the first part, or one named on a later part", () => {
    assert.equal(bounded("SUM(Sheet1!A1:B2:C3)"), "SUM(Sheet1!A1:C3)");
    assert.equal(bounded("SUM(sheet1!A:A:B2)"), "SUM(sheet1!A:B)");
    assert.equal(bounded("A1:B2:Sheet2!C3"), "Sheet2!A1:C3");
    assert.equal(bounded("Sheet2!A1:B2:Sheet2!C3"), "Sheet2!A1:C3");
    assert.equal(bounded("'My S'!A1:B2:C3", { ...SHEETS, own: "My S" }), "'My S'!A1:C3");
  });

  it("is #VALUE! across two sheets or after a span of sheets, #REF! where two later parts name two sheets", () => {
    ["SUM(Sheet2!A:A:B2)", "Sheet2!A1:B2:C3", "Sheet2:Sheet3!A1:B2:C3", "Sheet2:Sheet3!A:A:B:B", "Sheet2:Sheet3!A1:B2:Sheet2!C3"].forEach((body) =>
      assert.match(bounded(body), /#VALUE!/, body),
    );
    assert.equal(bounded("A1:Sheet2!B2:Sheet3!C3"), "#REF!");
  });

  it("leaves plain ranges, spans of sheets with one area, and what is no chain of areas as written", () => {
    [
      "A1:B2",
      "A:C",
      "Sheet2:Sheet3!A1:B2",
      "A1:B:C",
      "A1:2:C3",
      "A1:B2:C",
      "A1:B2:TRUE",
      "A1:B2:#REF!",
      "A1:B2:XFE1",
      "A1:B2:C1048577",
      "A1 : B2 : C3",
      '"A1:B2:C3"',
      "INDEX(A:A,1):B2:C3",
      "1.5:2:3",
      "",
    ].forEach((body) => assert.equal(bounded(body), body, body));
  });

  it("leaves a chain naming a sheet on its first part when the formula's own sheet is unknown", () => {
    assert.equal(bounded("Sheet2!A1:B2:C3", { ...SHEETS, own: null }), "Sheet2!A1:B2:C3");
    assert.equal(bounded("A1:B2:C3", { ...SHEETS, own: null }), "A1:C3");
  });

  it("leaves a chain of columns in a formula that binds names, where a name could read as a column", () => {
    assert.equal(bounded("LET(a,A1,b,B2,c,C3,SUM(a:b:c))"), "LET(a,A1,b,B2,c,C3,SUM(a:b:c))");
    assert.equal(bounded("LAMBDA(x,SUM(A:C:E:G))(1)"), "LAMBDA(x,SUM(A:C:E:G))(1)");
    assert.equal(bounded("LET(x,1,SUM(A1:B2:C3)+x)"), "LET(x,1,SUM(A1:C3)+x)");
  });
});

describe("range chains, against Excel's recorded answers", () => {
  recordedCases("range-chain-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const crossSheetData = (start: number): SheetData["data"] => [
  [{ v: start }, { v: start + 1 }],
  [{ v: start + 2 }, { v: start + 3 }],
];

/** Each formula's value at Sheet1!Z1 of its own workbook of three sheets, the data on Sheet2 and Sheet3. */
function crossSheetValue(formula: string): CellValue {
  const formulaRow = [...Array.from({ length: 25 }, () => ({ v: "" })), { v: formula }];
  const sheets: SheetData[] = [
    { name: "Sheet1", data: [formulaRow] },
    { name: "Sheet2", data: crossSheetData(1) },
    { name: "Sheet3", data: crossSheetData(10) },
  ];
  const formulaSheet = new SpreadsheetEngine().calculateWorkbook(sheets)[0];
  assert.ok(formulaSheet, "the formula sheet is calculated");
  return cellAt(formulaSheet.data, 0, 25);
}

describe("range chains across sheets, as Excel answers them (formulon cross_sheet_refs, Mac 365 ja-JP)", () => {
  it("are #VALUE! over two sheets or after a span of sheets", () => {
    [
      "=SUM(Sheet2!A:A:B2)",
      "=SUM(Sheet2:Sheet3!A:A:B2)",
      "=SUM(Sheet2:Sheet3!B2:A:A)",
      "=SUM(Sheet2:Sheet3!1:1:B3)",
      "=SUM(Sheet2:Sheet3!A:B:C1)",
      "=SUM(Sheet2:Sheet3!A1:B2:C3)",
      "=SUM(Sheet2:Sheet3!A:A:B:B)",
      "=SUM(Sheet2:Sheet3!1:1:2:2)",
      "=SUM(Sheet2:Sheet3!A1:B2:Sheet2!C3)",
      "=ROWS(Sheet2:Sheet3!A:A:B2)",
    ].forEach((formula) => assert.equal(crossSheetValue(formula), "#VALUE!", formula));
  });

  it("are the rectangle on one sheet the chain names after its first part", () => {
    assert.equal(crossSheetValue("=SUM(Sheet2!A1:A2:Sheet2!B2)"), crossSheetValue("=SUM(Sheet2!A1:B2)"));
  });
});

const DATA_ROWS = 12;
const DATA_COLUMNS = 8;
const FIRST_FORMULA_ROW = 40;
const FORMULA_COLUMN = 25;
const BLANK_EVERY = 5;
const TEXT_EVERY = 11;

/** A cell of the data block: numbers, some blanks and some text, so SUM, COUNTA and SUMPRODUCT tell areas apart. */
function dataCell(row: number, column: number): { v: string | number } {
  const mark = row * 7 + column * 3;
  if (mark % BLANK_EVERY === 0) return { v: "" };
  return { v: mark % TEXT_EVERY === 0 ? "t" : row * 10 + column };
}

/** Each formula's value, one per row of column Z from row 41, beside the data block on Sheet1. */
function valuesBeside(formulas: string[]): CellValue[] {
  const data = Array.from({ length: FIRST_FORMULA_ROW + formulas.length }, (_, row) =>
    row < DATA_ROWS ? Array.from({ length: DATA_COLUMNS }, (_cell, column) => dataCell(row, column)) : [],
  );
  formulas.forEach((formula, index) => {
    data[FIRST_FORMULA_ROW + index] = [...Array.from({ length: FORMULA_COLUMN }, () => ({ v: "" })), { v: formula }];
  });
  const sheet = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }])[0];
  assert.ok(sheet, "the sheet is calculated");
  return formulas.map((_, index) => cellAt(sheet.data, FIRST_FORMULA_ROW + index, FORMULA_COLUMN));
}

const READERS: readonly ((reference: string) => string)[] = [
  (reference) => `=SUM(${reference})`,
  (reference) => `=ROWS(${reference})`,
  (reference) => `=COLUMNS(${reference})`,
  (reference) => `=COUNTA(${reference})`,
  (reference) => `=INDEX(${reference},2,2)`,
  (reference) => `=SUMPRODUCT(${reference})`,
  (reference) => `=IFERROR(SUM(${reference}),-1)`,
];

const AT_ONCE = { timeout: 20_000 };
const baseSeed = Number(process.env.RANGE_CHAIN_SEED ?? Date.now() % 1_000_000);
const CHAINS = 200;

describe(`generated range chains (seed ${baseSeed})`, () => {
  it("answer as their bounding rectangle written out", AT_ONCE, () => {
    const random = seededRandom(baseSeed);
    const formulas = Array.from({ length: CHAINS }, () => {
      const { chain, rectangle } = generatedChain(random);
      const read = READERS[Math.floor(random() * READERS.length)] ?? READERS[0];
      return read ? { chain: read(chain), rectangle: read(rectangle) } : { chain: "", rectangle: "" };
    });
    const chains = formulas.map(({ chain }) => chain);
    const chainValues = valuesBeside(chains);
    const rectangleValues = valuesBeside(formulas.map(({ rectangle }) => rectangle));
    chains.forEach((chain, index) => assert.deepEqual(chainValues[index], rectangleValues[index], `seed ${baseSeed}: ${chain}`));
  });
});
