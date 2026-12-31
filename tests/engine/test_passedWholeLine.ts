// A whole column or row a LET, or an IFERROR or IFNA of a plain cell, passes to a range operator written beside it keeps
// its whole-line extent, as Excel's does (#987). The generated check: each such range answers what the range with the
// whole reference written in place answers. Rerun with PASSED_WHOLE_LINE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { passedBesideRange, passingBrackets } from "../../src/engine/passedWholeLine.ts";
import { boundWholeReferences, gridLinesBounded } from "../../src/engine/wholeReferences.ts";
import { passedLinesFor } from "../../src/engine/alikeEachTime.ts";
import { passingReader } from "../../src/engine/answeredReferences.ts";
import type { EvaluatorContext } from "../../src/engine/evaluatorContext.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const baseSeed = Number(process.env["PASSED_WHOLE_LINE_SEED"] ?? Date.now() % 1_000_000);
const SAMPLES = 40;
// Excel holds no formula longer than this many characters.
const EXCEL_FORMULA_LENGTH = 8192;
// The most whole rows the engine lays out: its cap on laid-out cells over the grid's width.
const LAID_OUT_ROWS = 8192;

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
  const brackets = passingBrackets(code);
  return brackets !== null && passedBesideRange(code, start, start + reference.length, brackets, takesLet);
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
      ["ROWS(LET(𠮷,B:B,𠮷):B3)", "B:B"],
    ].forEach(([code = "", reference = ""]) => assert.equal(passedIn(code, reference), true, code));
  });

  it("refuses any other place", () => {
    [
      ["ROWS(LET(x,B:B,x))", "B:B"],
      ["ROWS((LET(x,B:B,x)):B3)", "B:B"],
      ["ROWS(LET (x,B:B,x):B3)", "B:B"],
      ["COLUMNS(LET(xfd,B1,1:1):B3)", "1:1"],
      ["ROWS(LET(b,B:B,b):B3)", "B:B"],
      ["ROWS(LET(x,B:B,x)+B3)", "B:B"],
      ["ROWS(LET(x,B:B,y,SUM(1),x):B3)", "B:B"],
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

  it("answers as Excel where the engine drops a space or brackets beside the range operator, and through IFNA", () => {
    assert.deepEqual(
      answers(["=ROWS((LET(x,B:B,x)):B3)", "=ROWS(LET(x,B:B,x) :B3)", "=ROWS(IFNA(A2,C:C):B3)", "=COLUMNS(B3:IFNA(A2,1:1))"]),
      [1048576, 1048576, 1048576, 16384],
    );
  });

  it("passes every whole line a formula passes, beside a whole line read for its size", () => {
    const formulas = [
      "=ROWS(LET(x,B:B,x):B3)+ROWS(IFNA(A2,C:C):B3)",
      "=ROWS(LET(x,B:B,x):LET(y,C:C,y))",
      "=COLUMNS(LET(x,1:1,x):LET(y,3:3,y))",
      "=COLUMNS(LET(x,1:1,x):B1)+ROWS(B:B)",
      "=COLUMNS(LET(x,Data!1:2,x):Data!A1)",
      "=ROWS(IFNA(A2,Data!B:B):Data!B2)",
    ];
    assert.deepEqual(answers(formulas), [2 * 1048576, 1048576, 16384, 16384 + 1048576, 16384, 1048576]);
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

  it("is read as on main where INDIRECT writes a line, a LET binds a column the line writes, or the line is past the layout cap", () => {
    const [rows, columns] = [SHEET.length + 4, Math.max(...SHEET.map((row) => row.length))];
    const formulas = ['=SUMPRODUCT(LET(x,B:B,x):B3,INDIRECT("B:B"))', "=COLUMNS(LET(xfd,B1,1:1):B3)", "=ROWS(LET(b,B:B,b):B3)", "=ROWS(LET(x,B:EZ,x):B3)"];
    assert.deepEqual(answers(formulas), [35, columns, rows, rows]);
  });

  it("is read as on main where the formula holds a literal or a space, or leaves a whole line unbounded", () => {
    const formulas = [
      "=COLUMNS(LET(x,1:1,x):B1 A1:C1)",
      "=COLUMNS(IFERROR(A2,1:1):B1 A1:C1)",
      '=COLUMNS(LET(x,1:1,x):B1)+0*LEN("\\")',
      "=COLUMNS(LET(x,1:1,x):B1)+0*IF(FALSE,3:3%,0)",
      "=COLUMNS(LET(x,1:1,x):B1)+0*IF(FALSE,INDIRECT(B1),0)",
      "=COLUMNS(LET(x,1:1,x):B1)+IFERROR(\u017FUM(B1),0)",
      "=COLUMNS(LET(\u{20BB7},1:1,\u{20BB7}):B1)",
      `=COLUMNS(LET(x,1:1,x):B1)${"+0".repeat(EXCEL_FORMULA_LENGTH)}`,
    ];
    assert.deepEqual(answers(formulas), [3, 3, 3, 3, 3, 3, 3, 3]);
  });

  it("keeps an explicit range past the layout cap refused for its size", () => {
    assert.deepEqual(answers(["=ROWS(LET(x,B1:EZ1048576,x):B3)+ROWS(C:C)", "=ROWS(IFNA(A2,B1:EZ1048576):B3)"]), ["#NUM!", "#NUM!"]);
  });

  it("is read as on main where the fallback holds the caught error", () => {
    assert.deepEqual(answers(["=COLUMNS(IFNA(A2,2:2):B2)", "=COLUMNS(IFERROR(A2,2:2):B2)"]), ["#VALUE!", "#VALUE!"]);
  });

  it("writes rows out to the grid while they lay out, and bounds past that to the data", () => {
    const passedRows = (last: number): string => {
      const formula = `COLUMNS(LET(x,1:${last},x):B1)`;
      return boundWholeReferences(formula, () => ({ rows: 14, columns: 3 }), passedLinesFor(formula));
    };
    assert.equal(passedRows(LAID_OUT_ROWS), `COLUMNS(LET(x,A1:XFD${LAID_OUT_ROWS},x):B1)`);
    assert.equal(passedRows(LAID_OUT_ROWS + 1), `COLUMNS(LET(x,A1:C${LAID_OUT_ROWS + 1},x):B1)`);
  });

  it("is read as on main for a catcher whose first argument is calculated", () => {
    assert.deepEqual(answers(["=ROWS(IFERROR(NA(),B:B):B3)", "=ROWS(IFNA(1/0,B:B):B3)"]), [SHEET.length + 2, "#DIV/0!"]);
  });
});

describe("passingBrackets", () => {
  it("marks each bracket that encloses another, so a call holding more than plain arguments is not read", () => {
    const code = "LET(x,SUM(N(1)),x):B3";
    assert.deepEqual([...(passingBrackets(code)?.nesting ?? [])], [3, 9]);
    assert.equal(passingBrackets("SUM(B:B)"), null);
  });
});

describe("gridLinesBounded", () => {
  const bound = (whole: string): string => `<${whole}>`;

  it("bounds each occurrence of the reference written out to the grid as the whole line it spans, and no other", () => {
    assert.equal(gridLinesBounded("LET(x,B1:C1048576,y,x,y)", "b1:c1048576", bound), "LET(x,<B:C>,y,x,y)");
    assert.equal(gridLinesBounded("Data!A2:XFD3+'My S'!A1:XFD1", "Data!A2:XFD3", bound), "<Data!2:3>+'My S'!A1:XFD1");
    assert.equal(gridLinesBounded("'My S'!A1:XFD1", "'my s'!a1:xfd1", bound), "<'My S'!1:1>");
    assert.equal(gridLinesBounded("B1:B1048576+A2:XFD2*B1:B1048576", "B1:B1048576", bound), "<B:B>+A2:XFD2*<B:B>");
  });

  it("leaves a range short of the grid, one glued to another operand, and one past the layout cap as written", () => {
    assert.equal(gridLinesBounded("B1:B1048575+A1:XFE1", "B1:B1048575", bound), "B1:B1048575+A1:XFE1");
    assert.equal(gridLinesBounded("B1:B1048575+A1:XFE1", "A1:XFE1", bound), "B1:B1048575+A1:XFE1");
    assert.equal(gridLinesBounded("B1:B1048576:C3", "B1:B1048576", bound), "B1:B1048576:C3");
    assert.equal(gridLinesBounded("B1:EZ1048576+A1:XFD9000", "B1:EZ1048576", bound), "B1:EZ1048576+A1:XFD9000");
    assert.equal(gridLinesBounded("B1:EZ1048576+A1:XFD9000", "A1:XFD9000", bound), "B1:EZ1048576+A1:XFD9000");
  });

  it("leaves a line the bounding leaves as written, as a missing sheet's is", () => {
    assert.equal(
      gridLinesBounded("Gone!B1:B1048576", "Gone!B1:B1048576", (whole) => whole),
      "Gone!B1:B1048576",
    );
  });
});

describe("the evaluator's passing reader", () => {
  const AHEAD = { anew: false, value: false, picks: false, lets: false };
  const contextBounding = (bounded: string[]): EvaluatorContext => ({
    getCellValue: () => "",
    getRangeValues: () => [],
    evaluateFormula: () => "",
    boundWholeReferences: (whole) => {
      bounded.push(whole);
      return `${whole}!bounded`;
    },
  });

  it("reads a reference written out to the grid bounded by the context, and text as written without one", () => {
    const bounded: string[] = [];
    const reader = passingReader(contextBounding(bounded), AHEAD, () => false);
    assert.equal(reader.withinData("SUM(B1:B1048576)+C1:C1048576", "B1:B1048576"), "SUM(B:B!bounded)+C1:C1048576");
    assert.deepEqual(bounded, ["B:B"]);
    const plain = passingReader({ ...contextBounding([]), boundWholeReferences: undefined }, AHEAD, () => false);
    assert.equal(plain.withinData("SUM(B1:B1048576)", "B1:B1048576"), "SUM(B1:B1048576)");
  });
});
