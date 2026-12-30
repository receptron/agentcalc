// A LET name, a LAMBDA parameter or a defined name spelled as a column is not written into a reference with a fixed
// row (`A$1` with a name `a`, #965). Rerun the generated part with FIXED_ROW_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isFixedRowCellAt } from "../../src/engine/fixedRowColumn.ts";
import { substituteName } from "../../src/engine/nameBinding.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const BOUND = "(5)";
const COLUMN_VALUES = [[1], [2]];
const DRAWS = [0.3, 0.8];

/** Whether the word written from `from`, with `before` ahead of it, is a fixed-row cell. */
const cellAfter = ([before, from]: readonly [string, string]): boolean => isFixedRowCellAt(`${before}${from}`, before.length);

describe("isFixedRowCellAt", () => {
  it("is a whole word spelled as a cell on Excel's grid with `$` before its row, in any case", () => {
    const cases: [string, string][] = [
      ["", "A$1"],
      ["", "a$1"],
      ["", "xfd$1048576"],
      ["", "AB$12:B2"],
      ["SUM(", "A$1)"],
      ["", "A$1 "],
      ["1+", "A$1,"],
      ["B1:", "A$1+1"],
      ["S!B1:", "A$1"],
      ["", "A$1.:A2"],
      ["", "A$1.:.A2"],
      ["", "A$1. :A2"],
      ["", "A$1.  :.A2"],
    ];
    cases.forEach((parts) => assert.equal(cellAfter(parts), true, parts.join("")));
  });

  it("is not a word that continues past the row or before the column, lies past the grid, or is spelled otherwise", () => {
    const cases: [string, string][] = [
      ["", "A"],
      ["", "A1"],
      ["", "A$"],
      ["", "A$x"],
      ["", "A $1"],
      ["", "A$$1"],
      ["", "A$1x"],
      ["", "A$1_"],
      ["", "A$1."],
      ["", "A$1.5"],
      ["", "A$1.."],
      ["", "A$1.\t:A2"],
      ["", "A$1. x"],
      ["", "A$1$"],
      ["", "A$12é"],
      ["", "A$1\\x"],
      ["\\", "A$1"],
      ["$", "A$1"],
      ["x", "A$1"],
      ["1", "A$1"],
      [".", "A$1"],
      ["", "A$0"],
      ["", "A$1048577"],
      ["", "XFE$1"],
      ["", "rate$1"],
      ["", "a1$2"],
      ["", "é$1"],
      ["", "_a$1"],
      ["", "$1"],
      ["", ""],
    ];
    cases.forEach((parts) => assert.equal(cellAfter(parts), false, parts.join("")));
  });
});

describe("a bound name beside a word that only resembles a fixed-row cell", () => {
  it("is still written in, as before", () => {
    const cases: [string, string][] = [
      ["A$0", "(5)$0"],
      ["A$1x", "(5)$1x"],
      ["A$1.5", "(5)$1.5"],
      ["A$1\\x", "(5)$1\\x"],
      ["\\A$1", "\\(5)$1"],
      ["A $1", "(5) $1"],
    ];
    cases.forEach(([text, written]) => assert.equal(substituteName(text, { name: "a", text: BOUND }), written, text));
  });
});

const randomColumn = (random: Random): string => {
  const letters = indexToColumn(Math.floor(random() * EXCEL_COLUMNS));
  return random() < 0.5 ? letters.toLowerCase() : letters;
};
const randomRow = (random: Random): number => 1 + Math.floor(random() * EXCEL_ROWS);
// No letters around the word but a cell's, so the bound name can occur nowhere else in the text.
const BEFORE = ["", "1+(", "1+", "B1:", "(", "-", ","];
const AFTER = ["", ")", ":B2", "+1", ",2", " "];
const NOT_A_ROW = ["", ")", "+1", " $1", "$", "$x"];

describe("a bound name spelled as a column, generated", () => {
  const seed = Number(process.env["FIXED_ROW_SEED"] ?? Date.now() % 1_000_000);
  const trials = 500;

  it(`leaves a reference with a fixed row as written (seed ${seed})`, () => {
    forTrials(seed, trials, (random) => {
      const column = randomColumn(random);
      const reference = `${column}$${randomRow(random)}`;
      const text = `${pick(random, BEFORE)}${reference}${pick(random, AFTER)}`;
      assert.equal(substituteName(text, { name: column.toUpperCase(), text: BOUND }), text, `seed ${seed}: ${text}`);
    });
  });

  it(`still writes the name in where no fixed row follows it (seed ${seed})`, () => {
    forTrials(seed, trials, (random) => {
      const column = randomColumn(random);
      const [before, after] = [pick(random, BEFORE), pick(random, NOT_A_ROW)];
      const written = substituteName(`${before}${column}${after}`, { name: column, text: BOUND });
      assert.equal(written, `${before}${BOUND}${after}`, `seed ${seed}: ${before}${column}${after}`);
    });
  });
});

const answerWithName = (formula: string, refersTo: string): CellValue => {
  const data = [...COLUMN_VALUES.map(([value]) => [{ v: value }]), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names: [{ name: "a", refersTo }] }]);
  return sheet?.data[COLUMN_VALUES.length]?.[0] ?? null;
};

describe("a reference with a fixed row beside a name spelled as its column", () => {
  it("is read as the reference in a LET", () => {
    const cases: [string, CellValue][] = [
      ["=LET(a,5,SUM(A$1))", 1],
      ["=LET(a,5,SUM(a$1))", 1],
      ["=LET(a,5,A$2)", 2],
      ["=LET(a,5,SUM(A$1:A$2))", 3],
      ["=LET(a,5,SUM(A1:A$2))", 3],
      ["=LET(a,5,SUM(S!A$1:A$2))", 3],
      ["=LET(a,5,a+SUM(A$1))", 6],
      ["=LET(a,5,SUM(A$1)+a)", 6],
      ["=LET(z,A$1,a,5,SUM(z))", 1],
      ["=LET(z,A$1,a,5,x,IF(RAND()>0,z,B2),SUM(x))", 1],
      ["=LET(xfd,5,SUM(XFD$1)+xfd)", 5],
      ["=LET(a,5,SUM(A$1.:A2)+a)", 8],
      ["=LET(a,5,SUM(A$1.:.A$2)+a)", 8],
      ["=LET(a,5,SUM(A$1. :A2)+a)", 8],
    ];
    cases.forEach(([formula, expected]) => assert.equal(valueBelow(COLUMN_VALUES, formula), expected, formula));
  });

  it("is read as the reference in a LAMBDA whose parameter is spelled as its column", () => {
    const cases: [string, CellValue][] = [
      ["=LAMBDA(a,SUM(A$1))(5)", 1],
      ["=LET(f,LAMBDA(a,SUM(A$1)+a),f(5))", 6],
      ["=MAP({1},LAMBDA(a,SUM(A$1)+a))", 2],
    ];
    cases.forEach(([formula, expected]) => assert.equal(valueBelow(COLUMN_VALUES, formula), expected, formula));
  });

  it("leaves a drawing argument bound once by a LAMBDA whose parameter is spelled as the column", () => {
    const cases: [string, CellValue][] = [
      ["=LAMBDA(a,a+a)(RAND()+A$1)", 2.6],
      ["=LAMBDA(a,a+a+A$1)(RAND())", 1.6],
    ];
    cases.forEach(([formula, expected]) => {
      const drawn = withScriptedDraws(DRAWS, () => valueBelow(COLUMN_VALUES, formula));
      assert.deepEqual([drawn.answer, drawn.draws], [expected, 1], formula);
    });
  });

  it("is read as the reference beside a defined name spelled as its column", () => {
    assert.equal(answerWithName("=SUM(A$1)+a", "5"), 6);
    assert.equal(answerWithName("=a+SUM(A$1:A$2)", "5"), 8);
    assert.equal(answerWithName("=SUM(A$1.:A2)+a", "5"), 8);
    assert.equal(answerWithName("=SUM(A$1.:.A$2)+a", "5"), 8);
    assert.equal(answerWithName("=SUM(A$1. :A2)+a", "5"), 8);
    assert.equal(answerWithName("=SUM(A$1)+a(4)", "=LAMBDA(t,t+1)"), 6);
    assert.equal(answerWithName("=SUM(A$1. :A2)+a(4)", "=LAMBDA(t,t+1)"), 8);
  });
});

describe("a table header spelled as a fixed-row cell", () => {
  it("leaves a table header spelled as such a cell as written, beside a name spelled as its column", () => {
    const header = "Cost: A$1";
    const formula = `SUM(Sales[${header}])+a`;
    const data = [
      [header, "Cost: (5)$1", "=total", `=${formula}`, `=LET(a,5,${formula})`],
      [7, 20],
    ].map((row) => row.map((v) => ({ v })));
    const names = [
      { name: "a", refersTo: "5" },
      { name: "total", refersTo: `=${formula}` },
    ];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, tables: [{ name: "Sales", range: "A1:B2" }], names }]);
    assert.deepEqual(sheet?.data[0]?.slice(2), [12, 12, 12]);
  });
});
