// A whole column or row a LET, or an IFERROR or IFNA of a plain cell, passes to a range operator written beside it keeps
// its whole-line extent, as Excel's does (#987). The generated check: each such range answers what the range with the
// whole reference written in place answers. Rerun with PASSED_WHOLE_LINE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { passedBesideRange, passingBrackets } from "../../src/engine/passedWholeLine.ts";
import { boundWholeReferences, boundWithPassedLines } from "../../src/engine/wholeReferences.ts";
import { passedLinesFor } from "../../src/engine/alikeEachTime.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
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
// The most whole columns the engine lays out: its cap on laid-out cells over the grid's height.
const LAID_OUT_COLUMNS = 128;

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

  it("passes a whole line beside a whole line read for its size, and on another sheet", () => {
    const formulas = ["=COLUMNS(LET(x,1:1,x):B1)+ROWS(B:B)", "=COLUMNS(LET(x,Data!1:2,x):Data!A1)", "=ROWS(IFNA(A2,Data!B:B):Data!B2)"];
    assert.deepEqual(answers(formulas), [16384 + 1048576, 16384, 1048576]);
  });

  it("is read as on main, bounded to the sheet's data, where a formula passes two lines", () => {
    const formulas = ["=ROWS(LET(x,B:B,x):B3)+ROWS(IFNA(A2,C:C):B3)", "=ROWS(LET(x,B:B,x):LET(y,C:C,y))", "=COLUMNS(LET(x,1:1,x):LET(y,3:3,y))"];
    const [rows, columns] = [SHEET.length + formulas.length, Math.max(...SHEET.map((row) => row.length))];
    assert.deepEqual(answers(formulas), [2 * rows, rows, columns]);
  });

  it("answers the issue's cases", () => {
    assert.deepEqual(
      answers(["=ROWS(LET(x,B:B,x):B3)", "=COLUMNS(LET(x,1:1,x):B3)", "=ROWS(IFERROR(A2,B:B):B3)", "=ROWS(IFERROR(A1,B:B):B3)"]),
      [1048576, 16384, 1048576, 3],
    );
  });
  it("passes a whole line a LET answers directly", () => {
    assert.deepEqual(answers(["=COLUMNS(LET(x,B1,1:1):B3)"]), [16384]);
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
      "=COLUMNS(LET(x,1:1,x):B1)+0*IF(FALSE,\u017FUM(B1),0)",
      "=COLUMNS(LET(\u{20BB7},1:1,\u{20BB7}):B1)",
      `=COLUMNS(LET(x,1:1,x):B1)${"+0".repeat(EXCEL_FORMULA_LENGTH)}`,
    ];
    assert.deepEqual(answers(formulas), [3, 3, 3, 3, 3, 3, 3, 3]);
  });

  it("keeps an explicit range past the layout cap as main reads it", () => {
    assert.deepEqual(answers(["=ROWS(LET(x,B1:EZ1048576,x):B3)+ROWS(C:C)", "=ROWS(IFNA(A2,B1:EZ1048576):B3)"]), ["#NUM!", 1048576]);
  });

  it("is read as on main where the fallback holds the caught error", () => {
    assert.deepEqual(answers(["=COLUMNS(IFNA(A2,2:2):B2)", "=COLUMNS(IFERROR(A2,2:2):B2)"]), ["#VALUE!", "#VALUE!"]);
  });

  it("is read as on main for a catcher whose first argument is calculated", () => {
    assert.deepEqual(answers(["=ROWS(IFERROR(NA(),B:B):B3)", "=ROWS(IFNA(1/0,B:B):B3)"]), [SHEET.length + 2, "#DIV/0!"]);
  });
});

describe("a passed whole line at the layout cap", () => {
  it("passes rows as whole lines while they lay out, and bounds past that to the data alone", () => {
    const passedRows = (last: number): ReadonlyMap<string, string> => {
      const formula = `COLUMNS(LET(x,1:${last},x):B1)`;
      return boundWithPassedLines(formula, () => ({ rows: 14, columns: 3 }), passedLinesFor(formula)).passedLines;
    };
    assert.deepEqual([...passedRows(LAID_OUT_ROWS)], [[`A1:C${LAID_OUT_ROWS}`, `A1:XFD${LAID_OUT_ROWS}`]]);
    assert.deepEqual([...passedRows(LAID_OUT_ROWS + 1)], []);
  });

  it("passes columns as whole lines while they lay out, and bounds past that to the data alone", () => {
    const passedColumns = (count: number): ReadonlyMap<string, string> => {
      const last = indexToColumn(count);
      const formula = `ROWS(LET(x,B:${last},x):B3)`;
      return boundWithPassedLines(formula, () => ({ rows: 14, columns: 3 }), passedLinesFor(formula)).passedLines;
    };
    const last = indexToColumn(LAID_OUT_COLUMNS);
    assert.deepEqual([...passedColumns(LAID_OUT_COLUMNS)], [[`B1:${last}14`, `B1:${last}1048576`]]);
    assert.deepEqual([...passedColumns(LAID_OUT_COLUMNS + 1)], []);
  });
});

describe("a passed whole line over one cell of data", () => {
  /** What each formula, on a sheet of its own, answers over a sheet D whose only cell A1 holds `held`. */
  const answersOverOneCell = (held: string | number, formulas: readonly string[]): CellValue[] => {
    const [, sheet] = new SpreadsheetEngine().calculateWorkbook([
      { name: "D", data: [[{ v: held }]] },
      { name: "F", data: formulas.map((formula) => [{ v: formula }]) },
    ]);
    assert.ok(sheet, "the formula sheet is calculated");
    return formulas.map((_, at) => cellAt(sheet.data, at, 0));
  };
  const EACH_CALL = [
    "=SUM(LET(x,D!1:1,x):D!A1)",
    "=SUM(LET(x,D!A:A,x):D!A1)",
    "=COLUMNS(IFNA(D!A1,D!1:1):D!A1)",
    "=ROWS(D!A1:IFNA(D!A1,D!A:A))",
    "=COLUMNS(IFERROR(D!A1,D!1:1):D!A1)",
    "=ROWS(IFERROR(D!A1,D!A:A):D!A1)",
  ];

  it("answers the cell's error, as main does, where the call does not pass a line holding it", () => {
    assert.deepEqual(
      answersOverOneCell("=NA()", EACH_CALL),
      EACH_CALL.map(() => "#N/A"),
    );
  });

  it("spans the whole line where the call passes it", () => {
    assert.deepEqual(answersOverOneCell(1, ["=COLUMNS(LET(x,D!1:1,x):D!A1)", "=ROWS(LET(x,D!A:A,x):D!A1)"]), [16384, 1048576]);
  });
});

describe("a passed whole line beside another LET or line", () => {
  it("is read as on main where a choice lifts a call passing one of two lines", () => {
    const rows = [[1, 2, 3, 4].map((v) => ({ v })), [5, 6, 7, 8].map((v) => ({ v })), [{ v: "=NA()" }]];
    const choices = ["IF({TRUE},LET(x,1:1,x):B1,0)", "IF({TRUE},IFNA(A3,1:1):B1,0)", "CHOOSE({1},LET(x,1:1,x):B1)", "SWITCH({1},1,LET(x,1:1,x):B1)"];
    const formulas = choices.map((choice) => `=SUMPRODUCT(${choice},LET(y,2:2,y):B2)`);
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...rows, ...formulas.map((v) => [{ v }])] }]);
    assert.ok(sheet, "the sheet is calculated");
    assert.deepEqual(
      formulas.map((_, at) => cellAt(sheet.data, rows.length + at, 0)),
      formulas.map(() => 70),
    );
  });

  // Written in A3, inside the data, so the line bounded to it is B1:B3, which the name y with B1 spells too.
  const answerInData = (formula: string): CellValue => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [SHEET[0] ?? [], SHEET[1] ?? [], [{ v: formula }, { v: 5 }]] }]);
    assert.ok(sheet, "the sheet is calculated");
    return cellAt(sheet.data, 2, 0);
  };

  it("is read as on main where another LET binds a name a call within it passes", () => {
    const skipped = "=IF(FALSE,ROWS(LET(x,B:B,x):B3),LET(y,B1,ROWS(";
    const calls = ["LET(z,y:B3,z)", "IFERROR(A2,y:B3)", "IFNA(A2,y:B3)"];
    assert.deepEqual(
      calls.map((call) => answerInData(`${skipped}${call}:B3)))`)),
      [3, 3, 3],
    );
  });

  it("is read as on main where a catcher holds a call the evaluator rewrites, or a LET passes no line", () => {
    const skipped = "=IF(FALSE,ROWS(LET(x,B:B,x):B3),ROWS(";
    const sliced = ["IFERROR(A2,B1:TAKE(B3,1))", "IFNA(A2,B1:DROP(B3,0))"].map((call) => answerInData(`${skipped}${call}:B3))`));
    const siblings = ["LET(y,B1,y)", "ROWS(LET(y,B1:B2,y))", "IFERROR(A1,B1)", "IFNA(A1,B1)"].map((call) => answerInData(`=ROWS(LET(x,B:B,x):B3)+${call}`));
    assert.deepEqual([...sliced, ...siblings], [3, 3, 4, 5, 4, 4]);
  });

  it("is read as on main where two lines bound to the data read alike", () => {
    const [byRows, byColumns] = ["ROWS(LET(x,D!A:A,x):D!A1)", "COLUMNS(LET(y,D!1:1,y):D!A1)"];
    const [, sheet] = new SpreadsheetEngine().calculateWorkbook([
      { name: "D", data: [[{ v: 1 }]] },
      { name: "F", data: [[{ v: `=${byRows}+${byColumns}` }], [{ v: `=${byColumns}+${byRows}` }]] },
    ]);
    assert.ok(sheet, "the formula sheet is calculated");
    assert.deepEqual([cellAt(sheet.data, 0, 0), cellAt(sheet.data, 1, 0)], [2, 2]);
  });

  it("is widened for its own cell alone, before and after a cell it reads is calculated", () => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([
      {
        name: "S",
        data: [
          [{ v: "=IF(C1=3,ROWS(LET(x,B:B,x):B3),0)" }, { v: 1 }, { v: "=ROWS(LET(y,B1:B3,y):B3)" }],
          [{}, { v: 3 }],
          [{}, { v: 5 }],
        ],
      },
    ]);
    assert.ok(sheet, "the sheet is calculated");
    assert.deepEqual([cellAt(sheet.data, 0, 2), cellAt(sheet.data, 0, 0)], [3, 1048576]);
  });
});

describe("passingBrackets", () => {
  it("marks each bracket that encloses another, so a call holding more than plain arguments is not read", () => {
    const code = "LET(x,SUM(N(1)),x):B3";
    assert.deepEqual([...(passingBrackets(code)?.nesting ?? [])], [3, 9]);
    assert.equal(passingBrackets("SUM(B:B)"), null);
  });
});

describe("boundWithPassedLines", () => {
  const EXTENT = (): { rows: number; columns: number } => ({ rows: 14, columns: 3 });
  const bound = (formula: string) => boundWithPassedLines(formula, EXTENT, passedLinesFor(formula));

  it("bounds the formula as main does, and tells each passed line as bounded and as written out to the grid", () => {
    const formula = "COLUMNS(IFNA(A2,Data!1:2):B3)";
    assert.equal(bound(formula).text, boundWholeReferences(formula, EXTENT));
    assert.deepEqual([...bound(formula).passedLines], [["DATA!A1:C2", "Data!A1:XFD2"]]);
    assert.deepEqual([...bound(`ROWS(LET(x,B:B,x):B3)+${formula}`).passedLines], []);
  });

  it("passes no line whose bounded text is written anywhere it is not passed, or whose sheet is missing", () => {
    assert.deepEqual([...bound("ROWS(LET(x,B:B,x):B3)+SUM(B1:B14)").passedLines], []);
    assert.deepEqual([...boundWithPassedLines("ROWS(LET(x,Gone!B:B,x):B3)", () => null, passedLinesFor("")).passedLines], []);
  });
});

describe("the evaluator's passing reader", () => {
  const AHEAD = { anew: false, value: false, picks: false, lets: false, errors: false, decidedErrors: false, readerErrors: false };
  const CONTEXT: EvaluatorContext = { getCellValue: () => "", getRangeValues: () => [], evaluateFormula: () => "" };

  it("widens a passed reference to the line the cell's formula passes, and leaves any other as passed", () => {
    const reader = passingReader({ ...CONTEXT, passedLines: new Map([["B1:B14", "B1:B1048576"]]) }, AHEAD, () => false);
    assert.equal(reader.widened(" b1:b14 ", "LET(x,B1:B14,x)"), "B1:B1048576");
    assert.equal(reader.widened("B1:B14", "LET(x,y,x)"), "B1:B14");
    assert.equal(reader.widened("B1:B13", "LET(x,B1:B13,x)"), "B1:B13");
    assert.equal(passingReader(CONTEXT, AHEAD, () => false).widened("B1:B14", "LET(x,B1:B14,x)"), "B1:B14");
  });
});
