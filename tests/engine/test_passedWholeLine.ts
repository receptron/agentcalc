// A whole column or row a LET, or an IFERROR or IFNA of a plain cell, passes to a range operator written beside it keeps
// its whole-line extent, as Excel's does (#987). The generated check: each such range answers what the range with the
// whole reference written in place answers. Rerun with PASSED_WHOLE_LINE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { passedBesideRange } from "../../src/engine/passedWholeLine.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const baseSeed = Number(process.env["PASSED_WHOLE_LINE_SEED"] ?? Date.now() % 1_000_000);
const SAMPLES = 40;

// A1 = 1, A2 = `=NA()`, B1:B3 = 1, 3, 5 and C2 = 2, the sheet #987 was observed on with an error to catch; Data is a second sheet.
const SHEET = [
  [{ v: 1 }, { v: 1 }],
  [{ v: "=NA()" }, { v: 3 }, { v: 2 }],
  [{ v: "" }, { v: 5 }],
];
const OTHER: SheetData = {
  name: "Data",
  data: [
    [{ v: 4 }, { v: 6 }],
    [{ v: 8 }, { v: "" }, { v: 7 }],
  ],
};

/** What each formula answers, written below the sheet one per row, with `names` defined. */
function answers(formulas: readonly string[], names: { name: string; refersTo: string }[] = []): CellValue[] {
  const data = [...SHEET, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, ...(names.length === 0 ? {} : { names }) }, OTHER]);
  assert.ok(sheet, "the sheet is calculated");
  return formulas.map((_, at) => cellAt(sheet.data, SHEET.length + at, 0));
}

const expectPairs = (pairs: readonly (readonly [string, string])[], where: string): void => {
  const values = answers(pairs.flat());
  pairs.forEach(([formula, written], at) => assert.deepEqual(values[2 * at], values[2 * at + 1], `${where}: ${formula} answers as ${written}`));
};

const takesLet = (count: number): boolean => count >= 3 && count % 2 === 1;
const passedIn = (code: string, reference: string): boolean => {
  const start = code.indexOf(reference);
  return passedBesideRange(code, start, start + reference.length, takesLet);
};

describe("passedBesideRange", () => {
  it("permits a whole reference a LET, or a catcher of a plain cell, passes to a range operator right against it", () => {
    [
      ["ROWS(LET(x,B:B,x):B3)", "B:B"],
      ["ROWS(B3:LET(x,1:1,y,x,y))", "1:1"],
      ["SUM(let(x,Data!B:C,x):B3)", "Data!B:C"],
      ["ROWS(IFERROR(A2,B:B):B3)", "B:B"],
      ["ROWS(B3:IFNA(Data!A1,2:3))", "2:3"],
      ["LET(x,B:B,x):LET(y,C:C,y)", "C:C"],
    ].forEach(([code = "", reference = ""]) => assert.equal(passedIn(code, reference), true, code));
  });

  it("refuses any other place", () => {
    [
      ["ROWS(LET(x,B:B,x))", "B:B"],
      ["ROWS((LET(x,B:B,x)):B3)", "B:B"],
      ["ROWS(LET(x,B:B,x)+0:B3)", "B:B"],
      ["ROWS(LET(x,B:B,SUM(x)):B3)", "B:B"],
      ["ROWS(LET(x,SUM(B:B),x):B3)", "B:B"],
      ["ROWS(LET(x,A1,y,B:B,x):B3)", "B:B"],
      ["ROWS(IFERROR(NA(),B:B):B3)", "B:B"],
      ["ROWS(IFERROR(A1:A2,B:B):B3)", "B:B"],
      ["ROWS(IFERROR(B:B,A1):B3)", "B:B"],
      ["ROWS(IFNA(A2,B:B,1):B3)", "B:B"],
      ["ROWS(XLET(x,B:B,x):B3)", "B:B"],
      ["ROWS(INDEX(B:B,0):B3)", "B:B"],
      ["ROWS(LET(x,B:B,x:B3)", "B:B"],
      ["B:B", "B:B"],
    ].forEach(([code = "", reference = ""]) => assert.equal(passedIn(code, reference), false, code));
  });
});

const READERS = ["ROWS", "COLUMNS", "SUM", "COUNT", "COUNTA", "COUNTBLANK", "MAX"];
// No line holding A2, whose error a catcher's fallback may not hold (#841), and none holding the formulas' own cells.
const WHOLES = ["B:B", "C:C", "B:C", "1:1", "3:3", "Data!B:B", "Data!1:2"];
const PASSING = [(r: string) => `LET(x,${r},x)`, (r: string) => `LET(x,${r},y,x,y)`, (r: string) => `IFERROR(A2,${r})`, (r: string) => `IFNA(A2,${r})`];
const ENDS = ["B3", "C2", "A1", "D5"];

describe(`a whole line passed beside a range operator (seed ${baseSeed})`, () => {
  it("answers as the range with the whole reference written in place", () => {
    const random = seededRandom(baseSeed);
    const pairs = Array.from({ length: SAMPLES }, (): [string, string] => {
      const [reader, whole, passing, end] = [pick(random, READERS), pick(random, WHOLES), pick(random, PASSING), pick(random, ENDS)];
      const passed = random() < 0.5 ? `${passing(whole)}:${end}` : `${end}:${passing(whole)}`;
      return [`=${reader}(${passed})`, `=${reader}(${whole}:${end})`];
    });
    expectPairs(pairs, `seed ${baseSeed}`);
  });

  it("answers the issue's cases", () => {
    assert.deepEqual(
      answers(["=ROWS(LET(x,B:B,x):B3)", "=COLUMNS(LET(x,1:1,x):B3)", "=ROWS(IFERROR(A2,B:B):B3)", "=ROWS(IFERROR(A1,B:B):B3)"]),
      [1048576, 16384, 1048576, 3],
    );
  });
});

describe("a whole line passed where the formula is not permitted", () => {
  // The sheet holds the three rows above and one per formula, so main bounds a whole column to that height.
  it("is read as on main, bounded to the sheet's data, where the formula draws, calls back, or uses a defined name", () => {
    const rows = SHEET.length + 3;
    assert.deepEqual(
      answers(
        ["=ROWS(LET(x,B:B,x):B3)+0*RAND()", "=ROWS(LET(x,B:B,x):B3)+0*SUM(MAP({1},LAMBDA(v,v)))", "=ROWS(LET(x,B:B,x):B3)+0*N(one)"],
        [{ name: "one", refersTo: "=1" }],
      ),
      [rows, rows, rows],
    );
  });

  it("is read as on main where another whole reference is bounded to the data, so the two still pair", () => {
    const rows = SHEET.length + 4;
    const formulas = ["=ROWS(LET(x,B:B,x):B3)+SUM(C:C)", "=SUMPRODUCT(LET(x,B:B,x):B3,C:C)", "=SUMPRODUCT(IFERROR(A2,B:B):B3,C:C)", "=SUMPRODUCT(B:B:B3,C:C)"];
    assert.deepEqual(answers(formulas), [rows + 2, 6, 6, 6]);
  });

  it("is read as on main for a catcher whose first argument is calculated", () => {
    assert.deepEqual(answers(["=ROWS(IFERROR(NA(),B:B):B3)", "=ROWS(IFNA(1/0,B:B):B3)"]), [SHEET.length + 2, "#DIV/0!"]);
  });
});
