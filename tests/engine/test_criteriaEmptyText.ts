// A COUNTIF-family criteria tells a formula's empty text (`=""`) from a blank cell, as Excel does: "=" matches
// only the blank, "<>" only the empty text, "" both, and a pattern of `*` alone the empty text but never a
// blank. The generated check counts each criteria by an independent model of the four kinds of cell, over a
// range read whole, a range of stored values and formulas (the index), and a whole column (read sparse).
// Rerun with CRITERIA_EMPTY_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankReadings } from "../../src/engine/criteriaBlank.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("blankReadings", () => {
  it("reads = as the blank only and <> as anything but the blank", () => {
    assert.deepEqual(blankReadings("=", true), { blank: true, emptyText: false });
    assert.deepEqual(blankReadings("<>", false), { blank: false, emptyText: true });
  });

  it("keeps a pattern of * alone from a blank, but not from empty text", () => {
    assert.deepEqual(blankReadings("*", true), { blank: false, emptyText: true });
    assert.deepEqual(blankReadings("=**", true), { blank: false, emptyText: true });
    assert.deepEqual(blankReadings("<>*", false), { blank: true, emptyText: false });
    assert.deepEqual(blankReadings("!=*", false), { blank: true, emptyText: false });
  });

  it('reads both alike for any other criteria, as its matcher reads ""', () => {
    assert.deepEqual(blankReadings("", true), { blank: true, emptyText: true });
    assert.deepEqual(blankReadings("<>x", true), { blank: true, emptyText: true });
    assert.deepEqual(blankReadings("x", false), { blank: false, emptyText: false });
    assert.deepEqual(blankReadings("~*", false), { blank: false, emptyText: false });
    assert.deepEqual(blankReadings("<>~*", true), { blank: true, emptyText: true });
    assert.deepEqual(blankReadings(">a", false), { blank: false, emptyText: false });
    assert.deepEqual(blankReadings("<5", false), { blank: false, emptyText: false });
    assert.deepEqual(blankReadings("=>*", false), { blank: false, emptyText: false });
  });
});

type Written = string | number;

const SHEET_ROWS = 1048576;
// A range written to the sheet's last row, which the criteria functions read sparse past the cells held.
const COLUMN_A = `A1:A${SHEET_ROWS}`;
const COLUMN_B = `B1:B${SHEET_ROWS}`;

function answerOf(column: readonly Written[], formula: string): CellValue {
  const data = column.map((value, row) => [{ v: value }, { v: row + 1 }, { v: row === 0 ? formula : "" }]);
  const sheet = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data ?? [];
  return sheet[0]?.[2] ?? "";
}

// A1 `=""`, A2 blank, A3 "x"; B holds 1, 2, 3.
const MIXED: Written[] = ['=""', "", "x"];

describe("the COUNTIF family over a formula's empty text and a blank cell", () => {
  it("counts as Excel does", () => {
    const cases: [string, number][] = [
      ['=COUNTIF(A1:A3,"<>")', 2],
      ['=COUNTIF(A1:A3,"=")', 1],
      ['=COUNTIF(A1:A3,"")', 2],
      ['=COUNTIF(A1:A3,"*")', 2],
      ['=COUNTIF(A1:A3,"<>*")', 1],
      ['=COUNTIF(A1:A3,"<>"&A2)', 2],
      ['=COUNTIF(A1:A3,"<>"&A1)', 2],
      ['=COUNTIFS(A1:A3,"<>")', 2],
      ['=SUMIF(A1:A3,"<>",B1:B3)', 4],
      ['=SUMIFS(B1:B3,A1:A3,"=")', 2],
      ['=AVERAGEIF(A1:A3,"*",B1:B3)', 2],
      ['=AVERAGEIFS(B1:B3,A1:A3,"<>")', 2],
      ['=MAXIFS(B1:B3,A1:A3,"<>")', 3],
      ['=MINIFS(B1:B3,A1:A3,"*")', 1],
    ];
    cases.forEach(([formula, expected]) => assert.equal(answerOf(MIXED, formula), expected, formula));
  });

  it("reads a range to the last row alike, its blank cells past the sheet included", () => {
    assert.equal(answerOf(MIXED, `=COUNTIF(${COLUMN_A},"<>")`), 2);
    assert.equal(answerOf(MIXED, `=COUNTIF(${COLUMN_A},"*")`), 2);
    assert.equal(answerOf(MIXED, `=COUNTIF(${COLUMN_A},"=")`), SHEET_ROWS - 2);
    assert.equal(answerOf(MIXED, `=COUNTIFS(${COLUMN_A},"<>",${COLUMN_B},"<3")`), 1);
    assert.equal(answerOf(MIXED, `=SUMIF(${COLUMN_A},"<>",${COLUMN_B})`), 4);
  });

  it("reads a range of stored values and formulas (the index) alike", () => {
    const stored: Written[] = ['=""', "x", 5];
    assert.equal(answerOf(stored, '=COUNTIF(A1:A3,"<>")'), 3);
    assert.equal(answerOf(stored, '=COUNTIF(A1:A3,"=")'), 0);
    assert.equal(answerOf(stored, '=COUNTIF(A1:A3,"")'), 1);
    assert.equal(answerOf(stored, '=COUNTIF(A1:A3,"*")'), 2);
  });

  // formulon countif_edges.golden.json over {=\"\", a stored \"\", blank, apple}: "<>" 3, "=" 1, "*" 3, "" 3. A
  // cell here cannot keep a stored "" (it is blank), so it is left out; each other cell's part is the same.
  it("answers formulon's recorded mixed range, its stored empty text left out", () => {
    const recorded: Written[] = ['=""', "", "apple"];
    assert.equal(answerOf(recorded, '=COUNTIF(A1:A3,"<>")'), 2);
    assert.equal(answerOf(recorded, '=COUNTIF(A1:A3,"=")'), 1);
    assert.equal(answerOf(recorded, '=COUNTIF(A1:A3,"*")'), 2);
    assert.equal(answerOf(recorded, '=COUNTIF(A1:A3,"")'), 2);
  });
});

// The independent model: what each criteria matches among the four kinds of cell.
type Kind = "blank" | "emptyText" | "text" | "number";
const KIND_CELLS: Readonly<Record<Kind, readonly Written[]>> = { blank: [""], emptyText: ['=""'], text: ["x", "ab", '="x"'], number: [5, "=5"] };
const isText = (kind: Kind): boolean => kind === "text" || kind === "emptyText";
const textOf = (cell: Written): string => (typeof cell === "string" ? cell.replace(/^="?|"$/g, "") : "");

const MODEL: Readonly<Record<string, (kind: Kind, cell: Written) => boolean>> = {
  '"="': (kind) => kind === "blank",
  '"<>"': (kind) => kind !== "blank",
  '""': (kind) => kind === "blank" || kind === "emptyText",
  '"*"': isText,
  '"=*"': isText,
  '"<>*"': (kind) => !isText(kind),
  '"?"': (kind, cell) => kind === "text" && textOf(cell).length === 1,
  '"x"': (kind, cell) => kind === "text" && textOf(cell) === "x",
  '"<>x"': (kind, cell) => !(kind === "text" && textOf(cell) === "x"),
};
const KINDS: readonly Kind[] = ["blank", "emptyText", "text", "number"];
const RUNS = 60;
const MAX_ROWS = 7;

const baseSeed = Number(process.env["CRITERIA_EMPTY_TEXT_SEED"] ?? Date.now() % 1_000_000);

describe(`generated (seed ${baseSeed})`, () => {
  it("counts each criteria as the model of the four kinds of cell does", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: RUNS }).forEach((_, run) => {
      const kinds = Array.from({ length: 1 + Math.floor(random() * MAX_ROWS) }, () => pick(random, random() < 0.5 ? KINDS : KINDS.slice(1)));
      const column = kinds.map((kind) => pick(random, KIND_CELLS[kind]));
      const label = `seed ${baseSeed} run ${run}: ${JSON.stringify(column)}`;
      Object.entries(MODEL).forEach(([criteria, matches]) => {
        const expected = kinds.filter((kind, row) => matches(kind, column[row] ?? "")).length;
        assert.equal(answerOf(column, `=COUNTIF(A1:A${column.length},${criteria})`), expected, `${label} ${criteria}`);
        assert.equal(answerOf(column, `=COUNTIFS(A1:A${column.length},${criteria})`), expected, `${label} COUNTIFS ${criteria}`);
        const blanksBelow = kinds.length > 0 && matches("blank", "") ? SHEET_ROWS - column.length : 0;
        assert.equal(answerOf(column, `=COUNTIF(${COLUMN_A},${criteria})`), expected + blanksBelow, `${label} A:A ${criteria}`);
      });
    });
  });
});
