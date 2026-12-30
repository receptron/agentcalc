// A drawing IF table argument is decided ahead of a later argument that the lift probe calculates first (#659): a call
// answering a table read as one value (`INDEX(…)`, a one-cell `SORT(…)`). Its condition takes the cell's first draw, as
// the same arguments bound by LET in written order take it, so the answer and a later RAND() in the cell are the LET form's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";

const DIVIDING = { name: "D", data: [[{ v: "=1/0" }]] };
/** A cell of a calculated workbook: its sheet's index and its row, in the first column. */
type CellPlace = readonly [number, number];
const DRAWS_READ = 6;
const SPILL_SIDE = 2;

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([DIVIDING], [formula])[0] ?? null;

const DRAWS = String(answer(`=${Array.from({ length: DRAWS_READ }, () => "RAND()").join('&"|"&')}`))
  .split("|")
  .map(Number);
const [FIRST_DRAW = 0, SECOND_DRAW = 0, THIRD_DRAW = 0] = DRAWS;
const BETWEEN = (FIRST_DRAW + SECOND_DRAW) / 2;

/** A choice of `taken` when it is decided by the cell's first draw and of `other` when by its second. */
const choiceByFirstDraw = (taken: string, other: string): string => `IF(RAND()${FIRST_DRAW > SECOND_DRAW ? ">" : "<"}${BETWEEN},${taken},${other})`;

/** The same choice, the first draw deciding it FALSE: `taken` is its third argument. */
const falseByFirstDraw = (taken: string, other: string): string => `IF(RAND()${FIRST_DRAW > SECOND_DRAW ? "<" : ">"}${BETWEEN},${other},${taken})`;

/** The first rows and columns `formula` spills alone in the first cell of the formula sheet, empty cells null. */
function spilledRows(formula: string): (CellValue | null)[][] {
  const sheet = new SpreadsheetEngine().calculateWorkbook([DIVIDING, { name: "F", data: [[{ v: formula }]] }]).at(-1);
  assert.ok(sheet, formula);
  const rows = Array.from({ length: SPILL_SIDE }, (_, row) => row);
  return rows.map((row) => rows.map((col) => (row < sheet.data.length && col < (sheet.data[row]?.length ?? 0) ? cellAt(sheet.data, row, col) : null)));
}

// Each call: `%T` the drawing table, `%O` the later argument the lift probe reads; the table the first draw takes is the
// one each answers from in the LET form.
const CALLS: readonly (readonly [string, string, string, string])[] = [
  ["SMALL(%T,%O)", "{1;2}", "{3;4}", "INDEX(1+0*RAND()+{0},1)"],
  ["MATCH(1,%T,%O)", "{1;2}", "{2;1}", "INDEX(0*RAND()+{0},1)"],
  ["XMATCH(1,%T,%O)", "{1;2}", "{2;1}", "INDEX(0*RAND()+{0},1)"],
  ["SMALL(%T,%O)", "{1;2}", "{3;4}", "SORT(1+0*RAND())"],
  ["LARGE(%T,%O)", "{1;2}", "{3;4}", "SORT(2+0*RAND())"],
  ["PERCENTILE(%T,%O)", "{1;2}", "{3;4}", "SORT(0*RAND())"],
  ["MATCH(1,%T,%O)", "{1;2}", "{2;1}", "SORT(0*RAND())"],
  ["XMATCH(1,%T,%O)", "{1;2}", "{2;1}", "SORT(0*RAND())"],
  ["VLOOKUP(1,%T,%O,FALSE)", "{1,7;2,8}", "{3,7;4,8}", "SORT(1+0*RAND())"],
  ["HLOOKUP(1,%T,%O,FALSE)", "{1,2;7,8}", "{3,4;7,8}", "SORT(1+0*RAND())"],
  ["SMALL(%T,%O)", "{1;2}", "{3;4}", "INDEX({1;2}+0*RAND(),0)"],
  ["QUARTILE(%T,%O)", "{1;2;3;4}", "{5;6;7;8}", "SORT(2+0*RAND())"],
  ["QUARTILE.INC(%T,%O)", "{1;2;3;4}", "{5;6;7;8}", "SORT(2+0*RAND())"],
  ["QUARTILE.EXC(%T,%O)", "{1;2;3;4}", "{5;6;7;8}", "SORT(2+0*RAND())"],
  ["PERCENTILE.INC(%T,%O)", "{1;2;3;4}", "{5;6;7;8}", "SORT(0.25+0.5*RAND())"],
  ["PERCENTILE.EXC(%T,%O)", "{1;2;3;4}", "{5;6;7;8}", "SORT(0.25+0.5*RAND())"],
];

const written = (call: string, table: string, option: string): string => `=${call.replace("%T", table).replace("%O", option)}&"|"&RAND()`;
const boundByLet = (call: string, table: string, option: string): string =>
  `=LET(t,${table},o,${option},${call.replace("%T", "t").replace("%O", "o")})&"|"&RAND()`;

describe("a drawing IF table and a later argument the lift probe reads", () => {
  it("are drawn in written order, as LET binds them", () => {
    CALLS.forEach(([call, taken, other, option]) => {
      const table = choiceByFirstDraw(taken, other);
      assert.equal(answer(written(call, table, option)), answer(boundByLet(call, table, option)), call);
    });
  });

  it("are drawn in written order where the first draw decides the IF false", () => {
    CALLS.forEach(([call, taken, other, option]) => {
      const table = falseByFirstDraw(taken, other);
      assert.equal(answer(written(call, table, option)), answer(boundByLet(call, table, option)), call);
    });
  });

  it("spill over an array as the LET form does, the call failing or not", () => {
    ["SORT(2-2*RAND())", "SORT(2*RAND())"].forEach((option) => {
      const table = "IF(RAND()<0.5,{1;2},{3;4})";
      assert.deepEqual(
        spilledRows(`=SMALL(${table},${option})+{1;2}&"|"&RAND()`),
        spilledRows(`=LET(t,${table},o,${option},SMALL(t,o)+{1;2})&"|"&RAND()`),
        option,
      );
    });
  });

  it("spill every row as the LET form does", () => {
    [choiceByFirstDraw("{1;2}", "{3;4}"), falseByFirstDraw("{1;2}", "{3;4}")].forEach((table) => {
      const option = "INDEX({1;2}+0*RAND(),0)";
      assert.deepEqual(spilledRows(written("SMALL(%T,%O)", table, option)), spilledRows(boundByLet("SMALL(%T,%O)", table, option)), table);
    });
  });

  it("take the first draw for the decision and leave the third to the cell", () => {
    assert.equal(answer(written("SMALL(%T,%O)", choiceByFirstDraw("{1;2}", "{3;4}"), "SORT(1+0*RAND())")), `1|${String(THIRD_DRAW)}`);
  });

  it("answer as before where the later argument draws nothing", () => {
    const table = choiceByFirstDraw("{1;2}", "{3;4}");
    assert.equal(answer(written("SMALL(%T,%O)", table, "SORT(1)")), `1|${String(SECOND_DRAW)}`);
  });
});

// IFs the rule does not permit answer as on main, each value pinned from main's source: a condition overflowing to
// #NUM!, an IF of one or four arguments, a later argument that is not a whole argument or may fail, a scalar or
// reference branch, branches of two shapes, another lifted argument, a drawing argument after the later one, INDEX,
// whose row read through LET answers one cell where the written call spills it, and a call within an argument of
// another call (read as a range, retried over an array, or caught).
const FAILING = "SMALL(IF(RAND()<0.5,{1;2},{3;4}),SORT(2-2*RAND()))";
// Each range reader around a call the second draw makes fail, with main's answer: the call is calculated as on main.
const RANGE_READERS: readonly (readonly [string, CellValue])[] = [
  [`COUNTBLANK(${FAILING}+0)`, 0],
  [`COUNTBLANK(--${FAILING})`, 0],
  [`COUNTBLANK(${FAILING}%)`, 0],
  [`COUNTBLANK(ABS(${FAILING}))`, 0],
  [`COUNTIF(${FAILING},0)`, 0],
  [`COUNTIFS(${FAILING},0)`, 0],
  [`SUMIF(${FAILING},0)`, 0],
  [`AVERAGEIF(${FAILING},0)`, "#DIV/0!"],
  [`MAXIFS({1},${FAILING},1)`, 0],
  [`MATCH(1,${FAILING},0)`, "#N/A"],
  [`XMATCH(1,${FAILING})`, "#N/A"],
  [`LOOKUP(1,${FAILING})`, "#N/A"],
  [`VLOOKUP(1,${FAILING},1,FALSE)`, "#N/A"],
  [`HLOOKUP(1,${FAILING},1,FALSE)`, "#N/A"],
  [`XLOOKUP(1,${FAILING},{5},42)`, 42],
  [`XLOOKUP(1,${FAILING},{5})`, "#N/A"],
  [`COUNTUNIQUEIFS({1},${FAILING},1)`, 0],
  [`COUNTUNIQUEIFS({1},{1},1,${FAILING},1)`, 0],
];

describe("an IF the rule does not decide ahead", () => {
  it("is left to a reader reading it as a range, as on main", () => {
    RANGE_READERS.forEach(([formula, expected]) => assert.equal(answer(`=${formula}`), expected, formula));
    assert.equal(answer(`=IFERROR(COUNTBLANK(${FAILING}+0),99)&"|"&RAND()`), `0|${String(THIRD_DRAW)}`);
  });

  it("is left to an enclosing call retrying it over an array, as on main", () => {
    const rows = [`4|${String(THIRD_DRAW)}`, null];
    ["INT", "TRUNC"].forEach((name) =>
      assert.deepEqual(spilledRows(`=IFERROR(${name}(${FAILING})+{1;2},99)&"|"&RAND()`), [rows, [`5|${String(THIRD_DRAW)}`, null]], name),
    );
  });

  it("answers and draws as on main", () => {
    const cases: readonly (readonly [string, string])[] = [
      ['=IFERROR(SMALL(IF(RAND()<1E309,{1;2},{3;4}),SORT(1+0*RAND())),99)&"|"&RAND()', `99|${String(DRAWS[2])}`],
      ['=IFERROR(SMALL(IF(1E309>RAND(),{1;2},{3;4}),SORT(1+0*RAND())),99)&"|"&RAND()', `99|${String(DRAWS[2])}`],
      ['=IFERROR(MATCH(1,IF(RAND()<1,1,2,3),SORT(1+0*RAND())),99)&"|"&RAND()', "#ERROR!"],
      ['=IFERROR(MATCH(1,IF(RAND()<1),SORT(1+0*RAND())),99)&"|"&RAND()', "#ERROR!"],
      ['=IFERROR(COUNTIF(IF(RAND()<1,1,3),INDEX({1;2}+0*RAND(),0)),99)&"|"&RAND()', `0|${String(DRAWS[1])}`],
      ['=IFERROR(MATCH(1,IF(RAND()<1,1,3),INDEX({1;2}+0*RAND(),0)),99)&"|"&RAND()', `99|${String(DRAWS[3])}`],
      ['=IFERROR(VLOOKUP(1,IF(RAND()<0.5,{1;2},{3;4}),SORT(1+0*RAND())/0,FALSE),99)&"|"&RAND()', `99|${String(DRAWS[2])}`],
      ["=SMALL(IF(RAND()<0.5,TRUE,{3;4}),SORT(1+0*RAND()))", "3"],
      ['=IFERROR(MATCH(SORT(1/0),IF(RAND()<0.5,{1;2},{3;4}),SORT(1+0*RAND())),99)&"|"&RAND()', `99|${String(FIRST_DRAW)}`],
      ['=IFERROR(SMALL(IF(RAND()<0.5,{A2},{3}),SORT(1+0*RAND())),99)&"|"&RAND()', `3|${String(THIRD_DRAW)}`],
      ['=INDEX(IF(RAND()<0.5,{1;2},{3;4}),SORT(1+0*RAND()))&"|"&RAND()', `3|${String(THIRD_DRAW)}`],
      ['=INDEX(IF(RAND()<0.5,{1;2},{3;4}),INDEX(1+0*RAND()+{0},1))&"|"&RAND()', `3|${String(THIRD_DRAW)}`],
      ['=MATCH(ABS(1),IF(RAND()<0.5,{1;2},{2;1}),ABS(INDEX(0*RAND()+{0},1)))&"|"&RAND()', `2|${String(THIRD_DRAW)}`],
      ['=SMALL(IF(RAND()<0.5,{1,2;3,4}+RAND()+{5,6;7,8},{3,4;5,6;7,8}),SORT(1+0*RAND()))&"|"&RAND()', `3|${String(THIRD_DRAW)}`],
      [`=SMALL({1;2},SORT(${"0+".repeat(6500)}1+0*RAND()))`, "1"],
      ['=IFERROR(COUNTBLANK(SMALL(IF(RAND()<0.5,{1;2},{3;4}),SORT(2-2*RAND()))),99)&"|"&RAND()', `0|${String(THIRD_DRAW)}`],
      ['=IFERROR(COUNTBLANK(SMALL(IF(RAND()<0.5,{#N/A;2},{3;4}),SORT(1+0*RAND()))),99)&"|"&RAND()', `0|${String(THIRD_DRAW)}`],
      ['=IFERROR(COUNTBLANK(MATCH(9,IF(RAND()<0.5,{1;2},{3;4}),SORT(0*RAND()))),99)&"|"&RAND()', `99|${String(THIRD_DRAW)}`],
      ["=COUNTBLANK(SMALL(IF(RAND()<+0.5,{1;2},{3;4}),SORT(2-2*RAND())))", "0"],
      ['=IFERROR(COUNTBLANK((SMALL(IF(RAND()<0.5,{1;2},{3;4}),SORT(2-2*RAND())))),99)&"|"&RAND()', `0|${String(THIRD_DRAW)}`],
      ['=IFERROR(COUNTBLANK( ( SMALL(IF(RAND()<50%,{1;2},{3;4}),SORT(+2-2*RAND())) ) ),99)&"|"&RAND()', `0|${String(THIRD_DRAW)}`],
    ];
    cases.forEach(([formula, expected]) => assert.equal(String(answer(formula)), expected, formula));
  });

  it("draws an operand standing short of its argument once, as the LET form binding each draw in the order read (#968)", () => {
    const lifted = '=IFERROR(MATCH(1,IF(RAND()<1,1/0,{3;4}),SORT(1+0*RAND())+RAND()*0),99)&"|"&RAND()';
    const bound = '=LET(c,RAND()<1,s,SORT(1+0*RAND()),r,RAND(),IFERROR(MATCH(1,IF(c,1/0,{3;4}),s+r*0),99)&"|"&RAND())';
    assert.equal(String(answer(lifted)), `99|${String(DRAWS[3])}`);
    assert.equal(answer(lifted), answer(bound));
    const small = '=SMALL(IF(RAND()<0.5,{1;2},{3;4}),SORT(1+0*RAND())+0)&"|"&RAND()';
    assert.equal(String(answer(small)), `3|${String(THIRD_DRAW)}`);
    assert.equal(answer(small), answer('=LET(s,SORT(1+0*RAND()),c,RAND()<0.5,SMALL(IF(c,{1;2},{3;4}),s+0)&"|"&RAND())'));
  });

  it("spills as on main", () => {
    const drawnAfter = '=IFERROR(INDEX(IF(RAND()<0.5,{1,2;3,4},{3,4;5,6}),INDEX({1;2}+0*RAND(),0),1+0*RAND()),99)&"|"&RAND()';
    const last = String(DRAWS[DRAWS_READ - 1]);
    assert.deepEqual(spilledRows(drawnAfter), [
      [`3|${last}`, null],
      [`5|${last}`, null],
    ]);
    assert.deepEqual(spilledRows("=INDEX(IF(RAND()<0.5,{1,2;3,4},{3;4}),SORT(1+0*RAND()))"), [
      [3, null],
      [null, null],
    ]);
  });
});

describe("the readers a call is not decided within", () => {
  it("is decided in a cell another cell reads whatever that caller writes", () => {
    const decided = "SMALL(IF(RAND()<0.2,{1;2},{3;4}),SORT(1+0*RAND()))";
    const read = `=${decided}+SMALL(IF(RAND()<0.3,{1;2},{3;4}),SORT(1+0*RAND()))&"|"&RAND()`;
    const firstRow = (callerFormula: string): CellValue[] => {
      const sheet = new SpreadsheetEngine().calculateWorkbook([DIVIDING, { name: "F", data: [[{ v: callerFormula }, { v: read }]] }]).at(-1);
      return [cellAt(sheet?.data ?? [], 0, 0), cellAt(sheet?.data ?? [], 0, 1)];
    };
    const [, alone] = firstRow("1");
    [`"${decided}"`, '""'].forEach((unused) => assert.deepEqual(firstRow(`=IF(TRUE,B1,${unused})`), [alone, alone], unused));
  });

  it("is decided in a cell on another row or sheet whatever its caller writes", () => {
    const decided = "SMALL(IF(RAND()<0.5,{1;2},{3;4}),SORT(1+0*RAND()))";
    const target = `=${decided}&"|"&RAND()`;
    const unused = `"${decided}"`;
    const nextRow = (caller: string) => [DIVIDING, { name: "F", data: [[{ v: caller }], [{ v: target }]] }];
    const otherSheet = (caller: string) => [
      { name: "D", data: [[{ v: caller }]] },
      { name: "F", data: [[{ v: target }]] },
    ];
    const calledAndAlone = (sheets: (caller: string) => { name: string; data: { v: string }[][] }[], reference: string, at: readonly CellPlace[]) => {
      const [calling, called] = at.map(
        ([sheet, row]) =>
          (workbook: { name: string; data: { v: string }[][] }[]) =>
            cellAt(new SpreadsheetEngine().calculateWorkbook(workbook)[sheet]?.data ?? [], row, 0),
      );
      const alone = called?.(sheets("1"));
      assert.deepEqual(
        [calling, called].map((read) => read?.(sheets(`=IF(TRUE,${reference},${unused})`))),
        [alone, alone],
        reference,
      );
    };
    calledAndAlone(nextRow, "A2", [
      [1, 0],
      [1, 1],
    ]);
    calledAndAlone(otherSheet, "F!A1", [
      [0, 0],
      [1, 0],
    ]);
  });

  it("is decided again once the reader around it is left", () => {
    assert.equal(answer(`=COUNTBLANK(${FAILING})`), 0);
    assert.equal(answer(`=${FAILING}`), answer(`=LET(t,IF(RAND()<0.5,{1;2},{3;4}),o,SORT(2-2*RAND()),SMALL(t,o))`));
  });
});
