// Telling a blank cell apart from a stored 0. Get this wrong and an aggregate
// reports a plausible number computed over the wrong count — a blank counted as
// a value drags AVERAGE down and COUNT up, with nothing to show it happened.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isEmptyCell, isEmptyText } from "../../src/engine/cellEmpty.ts";
import type { SpreadsheetCell } from "../../src/engine/types.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("isEmptyCell — empty", () => {
  it("treats an absent cell as empty", () => {
    assert.equal(isEmptyCell(null), true);
    assert.equal(isEmptyCell(undefined), true);
  });

  it("treats an object with no value as empty", () => {
    assert.equal(isEmptyCell({}), true);
    assert.equal(isEmptyCell({ f: "0.00" }), true, "a format without a value is still empty");
  });

  it("treats a null or undefined stored value as empty", () => {
    assert.equal(isEmptyCell({ v: null }), true);
    assert.equal(isEmptyCell({ v: undefined }), true);
  });

  it("treats an empty string as empty, bare or wrapped", () => {
    assert.equal(isEmptyCell(""), true);
    assert.equal(isEmptyCell({ v: "" }), true);
  });
});

describe("isEmptyCell — not empty", () => {
  // The distinction the whole module exists for: a stored 0 is a value.
  it("treats a stored zero as a value", () => {
    assert.equal(isEmptyCell(0), false);
    assert.equal(isEmptyCell({ v: 0 }), false);
  });

  it("treats false as a value", () => {
    assert.equal(isEmptyCell(false), false);
    assert.equal(isEmptyCell({ v: false }), false);
  });

  it("treats any non-empty text as a value", () => {
    assert.equal(isEmptyCell("x"), false);
    assert.equal(isEmptyCell({ v: "hello" }), false);
    assert.equal(isEmptyCell({ v: "0" }), false, "a zero written as text is still a value");
  });

  it("treats a text of spaces as a value, bare or wrapped (GUIChatPluginSpreadsheet#1765)", () => {
    ["   ", " ", "\t", "\n", "\u00a0", " \t "].forEach((text) => {
      assert.equal(isEmptyCell(text), false, JSON.stringify(text));
      assert.equal(isEmptyCell({ v: text }), false, JSON.stringify(text));
    });
  });

  it("treats a number as a value", () => {
    assert.equal(isEmptyCell(42), false);
    assert.equal(isEmptyCell({ v: 42 }), false);
    assert.equal(isEmptyCell(-1), false);
  });
});

// 10, 20, 30 followed by two blanks. Excel divides by 3 and counts 3.
const withBlanks = (formula: string): SheetData => ({
  name: "S",
  data: [[{ v: 10 }, { v: formula }], [{ v: 20 }], [{ v: 30 }], [{ v: "" }], [{ v: null } as unknown as SpreadsheetCell]],
});

const calculateWithBlanks = (formula: string): unknown => cellAt(new SpreadsheetEngine().calculate(withBlanks(formula)).data, 0, 1);

// The same distinction driven through the engine: an aggregate over a range
// with blanks must count only the real values.
describe("blank cells are not values in an aggregate (#2358)", () => {
  it("excludes blanks from AVERAGE's denominator", () => {
    assert.equal(calculateWithBlanks("=AVERAGE(A1:A5)"), 20, "not 15, which counts the two blanks as 0");
  });

  it("excludes blanks from COUNT", () => {
    assert.equal(calculateWithBlanks("=COUNT(A1:A5)"), 3, "not 4");
  });

  // A blank would have read as 0, and 0 does not change a sum — so SUM is the
  // one aggregate the old behaviour got right, and it must stay right.
  it("leaves SUM unchanged", () => {
    assert.equal(calculateWithBlanks("=SUM(A1:A5)"), 60);
  });

  it("does not disturb MAX or MIN", () => {
    assert.equal(calculateWithBlanks("=MAX(A1:A5)"), 30);
    assert.equal(calculateWithBlanks("=MIN(A1:A5)"), 10);
  });

  // The line the fix walks: a stored 0 is a value and must still count, even
  // though a blank does not.
  it("still counts a stored zero", () => {
    const sheet: SheetData = { name: "S", data: [[{ v: 10 }, { v: "=COUNT(A1:A3)" }], [{ v: 0 }], [{ v: 20 }]] };
    assert.equal(cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 1), 3);
  });

  it("averages a stored zero in, but not a blank", () => {
    const sheet: SheetData = { name: "S", data: [[{ v: 6 }, { v: "=AVERAGE(A1:A3)" }], [{ v: 0 }], [{ v: "" }]] };
    assert.equal(cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 1), 3, "(6 + 0) / 2, the blank excluded");
  });
});

describe("blanks stay in the raw range so criteria and values stay aligned", () => {
  // SUMIF reads the criteria range and the sum range separately. Dropping
  // blanks from the raw list would compact each independently and shift the
  // rows out of alignment, aggregating the wrong values (Codex review on
  // #2383). A blank in the criteria column must NOT desync the two ranges.
  it("keeps SUMIF row-aligned when a criteria cell is blank", () => {
    const sheet: SheetData = {
      name: "S",
      data: [
        [{ v: 10 }, { v: 100 }, { v: '=SUMIF(A1:A4,">5",B1:B4)' }],
        [{ v: "" }, { v: 200 }],
        [{ v: 20 }, { v: 300 }],
        [{ v: 30 }, { v: 400 }],
      ],
    };
    // A1=10, A3=20, A4=30 are >5; their B values are 100, 300, 400 → 800.
    // If the blank A2 shifted the value range, B would misalign and the sum
    // would be wrong.
    assert.equal(cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 2), 800);
  });
});

describe("isEmptyText", () => {
  it("is true only for the empty text", () => assert.equal(isEmptyText(""), true));

  it("is false for spaces and any other text", () => {
    [" ", "   ", "\t", "\r\n", "\u00a0", "\u3000", "0", "x", " x "].forEach((text) => assert.equal(isEmptyText(text), false, JSON.stringify(text)));
  });
});

// A1 holds three spaces. LibreOffice 25.8.3.2 answers each of these as listed.
describe("a cell of spaces reads as the text it holds (GUIChatPluginSpreadsheet#1765)", () => {
  it("answers as LibreOffice does", () => {
    const cases: [string, unknown][] = [
      ["=ISBLANK(A1)", false],
      ['=A1=""', false],
      ["=LEN(A1)", 3],
      ["=ISTEXT(A1)", true],
      ["=COUNTA(A1)", 1],
      ["=COUNTBLANK(A1)", 0],
      ['=A1&"|"', "   |"],
      ["=SUM(A1,1)", 1],
      ["=A1+1", "#VALUE!"],
      ["=N(A1)", 0],
      ['=COUNTIF(A1,"")', 0],
      ['=T(A1)&"|"', "   |"],
      ['=TRIM(A1)=""', true],
    ];
    cases.forEach(([formula, expected]) => assert.equal(valueBelow([["   "]], formula), expected, formula));
  });

  it("holds its place against a spill, as a value does", () => {
    const spill = (below: string): unknown =>
      cellAt(new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: "=SEQUENCE(3)" }], [{ v: below }]] }).data, 0, 0);
    assert.equal(spill("  "), "#SPILL!");
    assert.equal(spill(""), 1);
  });

  it("leaves an empty cell blank", () => {
    const cases: [string, unknown][] = [
      ["=ISBLANK(A1)", true],
      ['=A1=""', true],
      ["=LEN(A1)", 0],
      ["=COUNTA(A1)", 0],
      ["=COUNTBLANK(A1)", 1],
    ];
    cases.forEach(([formula, expected]) => assert.equal(valueBelow([[""]], formula), expected, formula));
  });
});

const baseSeed = Number(process.env["SPACES_SEED"] ?? Date.now() % 1_000_000);
const SPACE_CHARACTERS = [" ", "\t", "\u00a0", "\u3000"];

describe(`a cell of spaces counts as written (seed ${baseSeed})`, () => {
  it("over generated runs of spaces", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 100 }).forEach(() => {
      const length = 1 + Math.floor(random() * 4);
      const text = Array.from({ length }, () => SPACE_CHARACTERS[Math.floor(random() * SPACE_CHARACTERS.length)] ?? " ").join("");
      const answers = ["=LEN(A1)", "=ISBLANK(A1)", "=COUNTA(A1)", "=COUNTBLANK(A1)"].map((formula) => valueBelow([[text]], formula));
      assert.deepEqual(answers, [length, false, 1, 0], `seed ${baseSeed}: ${JSON.stringify(text)}`);
    });
  });
});
