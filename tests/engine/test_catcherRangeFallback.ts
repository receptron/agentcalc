// An IFERROR or IFNA beside `:` whose first argument is calculated and whose fallback is several cells holding only
// written values passes that fallback where it catches the first, calculated once, as a plain-cell first argument and
// the same catcher bound by LET do (#957).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";

// The issue's sheet: A1 = 1, A2:A3 blank, A4 = 5, B3 = 1/0. The formula is written in A5.
const ROWS: StoredCellValue[][] = [
  [1, ""],
  ["", ""],
  ["", "=1/0"],
  [5, ""],
];
const COUNTED = ["RAND", "ABS"];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below `rows`, and how often RAND and ABS run while it is calculated. */
function countedBelow(formula: string, rows: StoredCellValue[][] = ROWS): { answer: CellValue; calls: Record<string, number> } {
  const definitions = COUNTED.map((name) => functionRegistry.get(name));
  const calls: Record<string, number> = {};
  definitions.forEach((definition) => {
    assert.ok(definition);
    functionRegistry.register({
      ...definition,
      handler: (args, context) => ((calls[definition.name] = (calls[definition.name] ?? 0) + 1), definition.handler(args, context)),
    });
  });
  try {
    return { answer: shown(valueBelow(rows, formula)), calls };
  } finally {
    definitions.forEach((definition) => definition && functionRegistry.register(definition));
  }
}

describe("a catcher beside `:` with a calculated first argument and a fallback of several written cells", () => {
  it("answers the issue's rows as the plain-cell first argument does", () => {
    [
      ["=SUM(IFERROR(B3,A1:A2):A3)", 1],
      ["=SUM(IFERROR(1/0,A1:A2):A3)", 1],
      ["=SUM(IFNA(NA(),A1:A2):A4)", 6],
      ["=SUM(IFERROR(RAND()/0,A1:A2):A4)", 6],
      ["=SUM(IFERROR(SQRT(-1),A2:A3):A4)", 5],
      ["=SUM(A4:IFERROR(1/0,A1:A2))", 6],
      ["=ROWS(IFERROR(1/0,A1:A2):A4)", 4],
      ["=COLUMNS(IFERROR(1/0,A1:B1):A2)", 2],
    ].forEach(([formula = "", answer]) => assert.equal(countedBelow(String(formula)).answer, answer, String(formula)));
  });

  it("answers as the same catcher bound by LET, its first argument calculated once", () => {
    const cases: readonly (readonly [string, string, Record<string, number>])[] = [
      ["=SUM(IFERROR(RAND()/0,A1:A2):A4)", "=LET(d,IFERROR(RAND()/0,A1:A2),SUM(d:A4))", { RAND: 1 }],
      ["=SUM(A4:IFNA(ABS(-1)*NA(),A1:A2))", "=LET(d,IFNA(ABS(-1)*NA(),A1:A2),SUM(A4:d))", { ABS: 1 }],
      ["=COUNTBLANK(IFERROR(ABS(-1)/0,A2:A3):A4)", "=LET(d,IFERROR(ABS(-1)/0,A2:A3),COUNTBLANK(d:A4))", { ABS: 1 }],
    ];
    cases.forEach(([written, bound, calls]) => {
      const passed = countedBelow(written);
      assert.deepEqual(passed.answer, countedBelow(bound).answer, written);
      assert.deepEqual(passed.calls, calls, written);
    });
  });

  it("answers the range end's error where the call does not catch its first argument, calculated once", () => {
    assert.deepEqual(countedBelow("=SUM(IFERROR(ABS(-1),A1:A2):A4)"), { answer: "#VALUE!", calls: { ABS: 1 } });
    assert.deepEqual(countedBelow("=SUM(IFNA(1/0,A1:A2):A4)"), { answer: "#DIV/0!", calls: {} });
  });
});

describe("the edges of a catcher's range fallback beside `:`", () => {
  it("passes a one-cell range written as a range, as the LET form does", () => {
    assert.equal(countedBelow("=SUM(IFERROR(1/0,A1:A1):A4)").answer, countedBelow("=LET(d,IFERROR(1/0,A1:A1),SUM(d:A4))").answer);
    assert.equal(countedBelow("=SUM(IFERROR(1/0,A1:A1):A4)").answer, 6);
  });

  it("spills a fallback both rows and columns wide whole, as the LET form does", () => {
    const block: StoredCellValue[][] = [
      [1, 2],
      [3, 4],
      [5, 6],
      [7, 8],
    ];
    assert.deepEqual(spilledBeside("=IFERROR(1/0,A1:B2):A4", block), block);
    assert.deepEqual(spilledBeside("=LET(d,IFERROR(1/0,A1:B2),d:A4)", block), block);
  });

  it("leaves a drawn first argument that may answer a reference to the call's own reading, as on main", () => {
    const pickingB3: StoredCellValue[][] = [
      [1, ""],
      ["", ""],
      ["", "=IF(RAND()>=0,A1,A2)"],
      [5, ""],
    ];
    ["=COUNTIF(IFERROR(IF(RAND()>=0,A1,A2),A1:A2):A4,1)", "=COUNTIF(IFNA(CHOOSE(1+RAND()*0,A1,A2),A1:A2):A4,1)"].forEach((formula) =>
      assert.equal(countedBelow(formula, pickingB3).answer, 0, formula),
    );
  });

  it("draws once however deep such catchers nest", () => {
    [1, 2, 3, 4].forEach((levels) => {
      const formula = `=${Array.from({ length: levels }).reduce<string>((inner) => `SUM(IFERROR(${inner}/0,A1:A2):A4)`, "RAND()")}`;
      assert.deepEqual(countedBelow(formula), { answer: 6, calls: { RAND: 1 } }, formula);
    });
  });

  it("leaves a fallback holding a formula, another sheet's cells or a cell a table may spill into to the call's own reading, as on main", () => {
    const withFormula: StoredCellValue[][] = [
      [1, ""],
      ["=1+1", ""],
      ["", ""],
      [5, ""],
    ];
    assert.equal(countedBelow("=SUM(IFERROR(1/0,A1:A2):A4)", withFormula).answer, "#VALUE!");
    assert.equal(countedBelow("=SUM(IFERROR(1/0,S!A1:A2):A4)").answer, "#VALUE!");
    const spillReaches: StoredCellValue[][] = [
      [1, "=SEQUENCE(2)"],
      ["", ""],
      ["", ""],
      [5, ""],
    ];
    assert.equal(countedBelow("=SUM(IFERROR(1/0,B2:B3):A4)", spillReaches).answer, "#VALUE!");
  });
});

describe("a calculated-first catcher whose fallback holds a number past the doubles", () => {
  it("passes a fallback holding a number past the doubles as the range written, drawing once", () => {
    // Past the doubles the cell reads as an error, which the cell's formula here lets the fallback pass.
    const pastDoubles: StoredCellValue[][] = [
      [2, ""],
      [Infinity, ""],
      ["", ""],
      [5, ""],
    ];
    assert.deepEqual(countedBelow("=SUM(IFERROR(RAND()/0,A1:A2):A4)", pastDoubles), {
      answer: countedBelow("=SUM(A1:A2:A4)", pastDoubles).answer,
      calls: { RAND: 1 },
    });
    assert.equal(countedBelow("=ROWS(IFERROR(RAND()/0,A1:A2):A4)", pastDoubles).answer, 4);
  });
});
