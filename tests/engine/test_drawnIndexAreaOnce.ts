// A cell formula reading one INDEX call through readers of a reference or its values, whose area is the one thing in it
// that draws, draws that area once and answers as the same formula with the area written as the value drawn: each
// reader reading the INDEX again in its own scope no longer draws again (#803). Any other formula is calculated as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { decidedLiteral, drawnIndexArea, withDrawnIndexAreaDecided } from "../../src/engine/drawnIndexArea.ts";
import { isSpreadsheetError, spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

// A1:A4 hold 1 to 4.
const STORED_ROWS = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }]];

/** The rows from the formula's cell down with RAND answering `draws` in turn, and how many times RAND was called. */
function drawnAnswer(formula: string, draws: readonly number[]): { answer: CellValue[][]; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const taken: number[] = [];
  functionRegistry.register({ ...rand, handler: () => (taken.push(1), draws[(taken.length - 1) % draws.length] ?? 0) });
  try {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...STORED_ROWS, [{ v: formula }]] }]);
    return { answer: sheet?.data.slice(STORED_ROWS.length) ?? [], draws: taken.length };
  } finally {
    functionRegistry.register(rand);
  }
}

/** What `formula` answers with its drawn area written as the value the area alone answers for `draws`, drawing nothing. */
function decidedAnswer(formula: string, draws: readonly number[]): { answer: CellValue[][]; draws: number } {
  const decided = withDrawnIndexAreaDecided(formula.slice(1), (area) => {
    const [cell] = drawnAnswer(`=${area}`, draws).answer[0] ?? [];
    assert.ok(cell !== undefined && cell !== null, area);
    return isSpreadsheetError(cell) ? spreadsheetError(cell) : cell;
  });
  assert.notEqual(decided, formula.slice(1), formula);
  return { answer: drawnAnswer(`=${decided}`, []).answer, draws: 1 };
}

const AREA_ONE_FIRST = [0.1, 0.9];
const AREA_TWO_FIRST = [0.9, 0.1];

const ISSUE_ROWS = [
  "=ROWS(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))",
  "=ISREF(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))",
  "=SINGLE(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))",
  "=ROWS(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*2)))",
  "=ROW(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*2)))",
  "=COLUMNS(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*2)))",
  '=CELL("address",A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))',
  "=SINGLE(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND())))))",
  "=TRIMRANGE(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(3*RAND())))",
  "=SINGLE(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))))",
  "=ROWS(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))))",
];

describe("a cell reading one INDEX whose area is its one draw", () => {
  it("draws once and answers as the area written as drawn, on the issue's rows", () => {
    assert.deepEqual(drawnAnswer(ISSUE_ROWS[0] ?? "", AREA_ONE_FIRST), { answer: [["#VALUE!"]], draws: 1 });
    assert.deepEqual(drawnAnswer(ISSUE_ROWS[7] ?? "", AREA_ONE_FIRST), { answer: [[3]], draws: 1 });
    assert.deepEqual(drawnAnswer(ISSUE_ROWS[9] ?? "", AREA_ONE_FIRST), { answer: [[1]], draws: 1 });
    ISSUE_ROWS.forEach((formula) =>
      [AREA_ONE_FIRST, AREA_TWO_FIRST].forEach((draws) => assert.deepEqual(drawnAnswer(formula, draws), decidedAnswer(formula, draws), formula)),
    );
  });

  it("does so over readers, references, positions and spellings of the area", () => {
    const indexes = ["(A1:A2,A3:A4)", "(A1:B2,A3:B4)", "A1:A4"].flatMap((reference) =>
      ["1,1", "{1;2},1", "0,1", "2,1", "1,{1,2}"].flatMap((positions) =>
        ["1+INT(3*RAND())", "IF(RAND()<0.5,1,2)", "ROUND(RAND(),0)+1", "1+INT(300%*RAND())", "CHOOSE(1+INT(2*RAND()),2,1)"].map(
          (area) => `INDEX(${reference},${positions},${area})`,
        ),
      ),
    );
    const readers = [
      "{i}",
      "A1:{i}",
      "{i}:A4",
      "ROWS(A1:{i})",
      "SINGLE({i})",
      "SUM(TRIMRANGE({i}))",
      "SINGLE(SUM(TRIMRANGE(A1:{i})))",
      "COUNTA(TRIMRANGE({i},1,2))",
      "ISREF({i})",
    ];
    const formulas = indexes.flatMap((index) => readers.map((reader) => `=${reader.replace("{i}", index)}`));
    formulas.forEach((formula) =>
      [AREA_ONE_FIRST, AREA_TWO_FIRST, [0.6, 0.2]].forEach((draws) => assert.deepEqual(drawnAnswer(formula, draws), decidedAnswer(formula, draws), formula)),
    );
  });

  it("answers the pins that read the area again as the area written as drawn", () => {
    const pins: readonly (readonly [string, readonly number[], CellValue, number])[] = [
      ["=SUM(A1:INDEX((A1:A2,A3:A4),2,1,IF(RAND()<0.5,1,2)))", AREA_TWO_FIRST, 10, 1],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)))", AREA_TWO_FIRST, 6, 1],
      ["=SUM(INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4)", AREA_ONE_FIRST, 10, 1],
      ["=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(300%*RAND()))))", AREA_ONE_FIRST, 3, 1],
      ["=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,+1+INT(3*RAND()))))", AREA_ONE_FIRST, 3, 1],
      ["=ROWS(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))))", AREA_ONE_FIRST, 1, 1],
    ];
    pins.forEach(([formula, draws, answer, count]) => assert.deepEqual(drawnAnswer(formula, draws), { answer: [[answer]], draws: count }, formula));
  });
});

// Formulas outside the permitted form: another draw, reader, place, sheet, spacing, reference, position or area.
const NO_DRAWN_AREA = [
  "",
  "RAND()",
  "INDEX((A1:A2,A3:A4),1,1,2)",
  "INDEX((A1:A2,A3:A4),1,1)",
  "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))+RAND()",
  "SUM(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())),RAND())",
  "AVERAGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())))",
  "SUM(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())),1)",
  "TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())),A1)",
  "CELL(A5,INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())))",
  "S!A1:INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))",
  "INDEX((S!A1:A2,A3:A4),1,1,1+INT(2*RAND()))",
  "INDEX (A1:A4,1,1,1+INT(2*RAND()))",
  "INDEX((A:A,B:B),1,1,1+INT(2*RAND()))",
  "INDEX(OFFSET(A1,0,0,2),1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),A1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),1+RAND(),1,1)",
  "INDEX((A1:A2,A3:A4),1,1,RAND()+RAND())",
  'INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,"1","2"))',
  "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,,2))",
  "INDEX((A1:A2,A3:A4),1,1,INDEX({1;2},1+INT(2*RAND())))",
  "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,TRUE,2))",
  "INDEX((A1:A2,A3:A4),1,1,x+INT(2*RAND()))",
  "A1:A2:INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())):A2:A4",
  "(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())))",
  "SUM(",
  "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()",
];

describe("drawnIndexArea", () => {
  const area = (formula: string): string | null => {
    const span = drawnIndexArea(formula);
    return span === null ? null : formula.slice(span.start, span.end);
  };

  it("finds the area of an INDEX read through permitted readers", () => {
    assert.equal(area("INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))"), "1+INT(2*RAND())");
    assert.equal(area("SINGLE(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1, IF(RAND()<0.5,1,2) ))))"), "IF(RAND()<0.5,1,2)");
    assert.equal(area("rows( $A$1:index(A1:A4,0,1,1+INT(2*RAND())) )"), "1+INT(2*RAND())");
    assert.equal(area("INDEX((A1:A2,A3:A4),1,1,RAND()<0.5):A4"), "RAND()<0.5");
    assert.equal(area('CELL("address",TRIMRANGE(A1:INDEX((A1:A2,A3:A4),{1;2},1,RANDBETWEEN(1,2)),2,1))'), "RANDBETWEEN(1,2)");
  });

  it("finds none in any other formula", () => {
    NO_DRAWN_AREA.forEach((formula) => assert.equal(drawnIndexArea(formula), null, formula));
  });

  it("writes the area as the literal of the value drawn, once, or leaves the formula", () => {
    const calls: string[] = [];
    const twoDraws = "ROWS(A1:INDEX(A1:A4,1+INT(2*RAND()),1,1+INT(2*RAND())))";
    assert.equal(
      withDrawnIndexAreaDecided(twoDraws, (text) => (calls.push(text), 2)),
      twoDraws,
    );
    assert.equal(
      withDrawnIndexAreaDecided("ROWS(A1:INDEX(A1:A4,1,1,1+INT(2*RAND())))", (text) => (calls.push(text), 2)),
      "ROWS(A1:INDEX(A1:A4,1,1,2))",
    );
    assert.deepEqual(calls, ["1+INT(2*RAND())"]);
    assert.equal(
      withDrawnIndexAreaDecided("INDEX(A1:A4,1,1,RAND())", () => "text"),
      "INDEX(A1:A4,1,1,RAND())",
    );
    assert.equal(
      withDrawnIndexAreaDecided("SUM(1)", () => assert.fail("no area to draw")),
      "SUM(1)",
    );
  });
});

describe("decidedLiteral", () => {
  it("writes a number, a logical and an error as the formula reads them", () => {
    assert.equal(decidedLiteral(2), "2");
    assert.equal(decidedLiteral(1.25), "1.25");
    assert.equal(decidedLiteral(-1), "(-1)");
    assert.equal(decidedLiteral(1e-9), "(1e-9)");
    assert.equal(decidedLiteral(1e21), "(1e+21)");
    assert.equal(decidedLiteral(true), "TRUE");
    assert.equal(decidedLiteral(false), "FALSE");
    assert.equal(decidedLiteral(spreadsheetError("#DIV/0!")), "#DIV/0!");
  });

  it("writes nothing for what no literal stands for", () => {
    [Number.NaN, Number.POSITIVE_INFINITY, "2", [[1]]].forEach((value) => assert.equal(decidedLiteral(value), null, String(value)));
  });
});
