// An IFERROR or IFNA ending a range that is the whole first argument of an outer IF, IFS, CHOOSE, SWITCH, IFERROR or
// IFNA (decidingRangeEnd.ts), in a formula that draws nothing, is read as the range it passes, so the outer call spills
// over it as over the range written; anywhere else the permit refuses, the formula reads as on main.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { passesDecidingErrorsAround } from "../../src/engine/errorPassingPermit.ts";
import { spilledBlockBeside } from "./formulaAnswers.ts";

// A1 = 1, A2 = 2, A3 = 3: the issue's sheet, a cell below it.
const ROWS: StoredCellValue[][] = [[1], [2], [3]];
const NA_FIRST: StoredCellValue[][] = [["=NA()"], [2], [3]];
// A1 an error, A2 an error the catcher's fallback passes, A3 = 3.
const ERROR_FALLBACK: StoredCellValue[][] = [["=1/0"], ["=NA()"], [3]];

const shown = (cell: CellValue): CellValue => (isSpreadsheetErrorValue(cell) ? cell.code : cell);
const spilled = (formula: string, rows: StoredCellValue[][] = ROWS): CellValue[][] => spilledBlockBeside(formula, rows).map((row) => row.map(shown));

/** How many times RANDBETWEEN's handler runs while `formula` is calculated beside `ROWS`, and what it spills. */
function drawsWhile(formula: string): { draws: number; answer: CellValue[][] } {
  const definition = functionRegistry.get("RANDBETWEEN");
  assert.ok(definition);
  const draws = { count: 0 };
  functionRegistry.register({
    ...definition,
    handler: (args, context) => {
      draws.count += 1;
      return definition.handler(args, context);
    },
  });
  try {
    return { answer: spilled(formula), draws: draws.count };
  } finally {
    functionRegistry.register(definition);
  }
}

describe("a catcher range end as an outer choice's deciding argument", () => {
  it("spills as the range written out, for each outer choice", () => {
    [
      ["=IFNA(IFERROR(1/0,A1):A2,5)", "=IFNA(A1:A2,5)"],
      ["=IFERROR(IFERROR(1/0,A1):A2,5)", "=IFERROR(A1:A2,5)"],
      ['=IF(IFERROR(1/0,A1):A2,"y","n")', '=IF(A1:A2,"y","n")'],
      ['=IFS(IFNA(NA(),A1):A2,"a")', '=IFS(A1:A2,"a")'],
      ['=CHOOSE(IFERROR(1/0,A1):A2,"a","b")', '=CHOOSE(A1:A2,"a","b")'],
      ['=SWITCH(A1:IFERROR(1/0,A2),1,"a","b")', '=SWITCH(A1:A2,1,"a","b")'],
      ["=IFNA(IFNA(IFERROR(1/0,A1):A3,7),5)", "=IFNA(IFNA(A1:A3,7),5)"],
    ].forEach(([written = "", out = ""]) => assert.deepEqual(spilled(written), spilled(out), written));
  });

  it("passes a plain-cell first, or a fallback holding an error after a plain-cell first, as the range written out", () => {
    const cases: [string, string, StoredCellValue[][]][] = [
      ["=IFNA(IFNA(A1,A2):A3,5)", "=IFNA(A1:A3,5)", ROWS],
      ["=IFNA(IFERROR(A3,A1):A2,5)", "=IFNA(A3:A2,5)", ROWS],
      ["=IFNA(IFNA(A1,A2):A3,5)", "=IFNA(A2:A3,5)", NA_FIRST],
      ["=IFNA(IFNA(A3,A1):A2,5)", "=IFNA(A3:A2,5)", NA_FIRST],
      ["=IFERROR(IFERROR(A2,A1):A3,5)", "=IFERROR(A2:A3,5)", NA_FIRST],
      ["=IFNA(IFERROR(A1,A2):A3,5)", "=IFNA(A2:A3,5)", ERROR_FALLBACK],
    ];
    cases.forEach(([written, out, rows]) => assert.deepEqual(spilled(written, rows), spilled(out, rows), written));
  });

  it("answers the range end's error where the catcher passes no reference", () => {
    assert.deepEqual(spilled("=IFNA(IFERROR(1,A1):A2,5)"), [["#VALUE!"]]);
    assert.deepEqual(spilled("=IFERROR(IFNA(1/0,A1):A2,5)"), [[5]]);
  });

  it("passes a calculated first's fallback holding an error as the range written out, as at the top level", () => {
    [
      ["=IFNA(IFERROR(1/0,A1):A2,5)", "=IFNA(A1:A2,5)"],
      ["=IFERROR(IFNA(NA(),A1):A3,7)", "=IFERROR(A1:A3,7)"],
      ["=SUM(IFERROR(1/0,A1):A2)", "=SUM(A1:A2)"],
    ].forEach(([written = "", out = ""]) => assert.deepEqual(spilled(written, NA_FIRST), spilled(out, NA_FIRST), written));
    assert.deepEqual(spilled("=IFNA(IFERROR(1/0,A1):A2,5)", NA_FIRST), [[5], [2]]);
  });
});

// The outer choices, each with `#` for its first argument, and the values A1 is given; A2 = 2 and A3 = 3.
const OUTERS = ["IFNA(#,5)", "IFERROR(#,5)", 'IF(#,"y","n")', 'IFS(#,"a")', 'CHOOSE(#,"a","b")', 'SWITCH(#,1,"a","b")', "IFNA(IF(#,1,2),5)"];
const FIRST_CELL_VALUES: StoredCellValue[] = [1, "x", "", "=1/0", "=NA()"];

/** What the catcher `name` of `first` (A1 or 1/0), falling back on A3, passes beside A1 holding `a1`: a cell, or the
 *  error code the range end answers. */
function passedBy(name: string, first: string, a1: StoredCellValue): string {
  const error = first === "1/0" ? "#DIV/0!" : a1 === "=1/0" ? "#DIV/0!" : a1 === "=NA()" ? "#N/A" : null;
  const caught = name === "IFERROR" ? error !== null : error === "#N/A";
  if (caught) return "A3";
  return first === "A1" ? "A1" : (error ?? "#VALUE!");
}

describe("a catcher range end as a deciding argument, generated", () => {
  it("answers as the range written out, for every outer choice, catcher, side, first argument and value in A1", () => {
    OUTERS.forEach((outer) =>
      ["IFERROR", "IFNA"].forEach((name) =>
        ["A1", "1/0"].forEach((first) =>
          FIRST_CELL_VALUES.forEach((a1) => {
            const rows: StoredCellValue[][] = [[a1], [2], [3]];
            const passed = passedBy(name, first, a1);
            [
              [`${name}(${first},A3):A2`, passed.startsWith("#") ? passed : `${passed}:A2`],
              [`A2:${name}(${first},A3)`, passed.startsWith("#") ? passed : `A2:${passed}`],
            ].forEach(([range = "", out = ""]) => {
              const formula = `=${outer.replace("#", range)}`;
              assert.deepEqual(spilled(formula, rows), spilled(`=${outer.replace("#", out)}`, rows), `${formula} beside A1 ${String(a1)}`);
            });
          }),
        ),
      ),
    );
  });
});

describe("a catcher range end the permit refuses reads as on main", () => {
  it("keeps a range in a later argument, in an operation, spaced, grouped or read by an aggregate around the choice", () => {
    [
      ["=IF(TRUE,IFERROR(1/0,A1):A2)", [[1], [2]]],
      ["=IFNA(IFERROR(1/0,A1):A2>1,5)", [["#VALUE!"]]],
      ["=IFNA(IFERROR (1/0,A1):A2,5)", [["#VALUE!"]]],
      ["=IFNA((IFERROR(1/0,A1):A2),5)", [["#VALUE!"]]],
      ["=SUM(IFNA(IFERROR(1/0,A1):A2,5))", [["#VALUE!"]]],
    ].forEach(([formula, answer]) => assert.deepEqual(spilled(String(formula)), answer, String(formula)));
  });

  it("keeps a formula drawing outside the catcher, or holding another range beside a call", () => {
    [
      ["=IFNA(IFERROR(1/0,A1):A2,RANDBETWEEN(5,5))", [["#VALUE!"]]],
      ["=IFNA(IFERROR(1/0,A1):A2,IF(TRUE,A1):A3)", [["#VALUE!"]]],
    ].forEach(([formula, answer]) => assert.deepEqual(spilled(String(formula)), answer, String(formula)));
  });

  it("keeps a formula writing a name that answers anew, drawing once", () => {
    [
      "=IFNA(IFERROR(RANDBETWEEN(1,1)/0,A1):A2,5)",
      "=IFNA(IFERROR(IF(RANDBETWEEN(1,1),A1,A3),A3):A2,5)",
      '=IF(A1:IFERROR(RANDBETWEEN(1,1)/0,A3),"y","n")',
      "=IF(IFNA(IFERROR(RANDBETWEEN(1,1)/0,A1):A2,5),A1,0)",
      "=IF(IFERROR(IF(RANDBETWEEN(1,1),A1,A3),A1):A2,A1,0)",
    ].forEach((formula) => assert.deepEqual(drawsWhile(formula), { draws: 1, answer: [["#VALUE!"]] }, formula));
    assert.deepEqual(spilled("=IFNA(IFERROR(NOW()/0,A1):A2,5)"), [["#VALUE!"]]);
  });

  it("reads nothing inside a choosing call refused for its argument count", () => {
    // Written in C1, the catcher's first is the formula's own cell: reading it ahead would loop.
    [
      "=IFNA(IFERROR(C1,A1):A2)",
      "=IF(IFERROR(C1,A1):A2)",
      "=IFERROR(IFERROR(C1,A1):A2,5,6)",
      "=IFNA(IF(IFERROR(C1,A1):A2),5)",
      "=IFS(IFERROR(C1,A1):A2,1,2)",
      "=IFNA(IFS(IFERROR(C1,A1):A2,1,2),5)",
    ].forEach((formula) => assert.deepEqual(spilled(formula), [["#ERROR!"]], formula));
  });
});

describe("a catcher range end the permit refuses for what else the formula writes", () => {
  it("keeps an absolute reference in the catcher, and a formula the evaluator rewrites before reading it", () => {
    [
      "=IFNA(IFERROR(1/0,$A$1):A2,5)",
      "=IFNA(IFERROR($A$1,A3):A2,5)",
      "=IFNA(IFERROR(1/0,A1): A2,5)",
      "=IFNA(IFERROR(1/0,A1):(A2),5)",
      "=IFNA(IFERROR(1/0,A1):TAKE(A2:A3,1),5)",
    ].forEach((formula) => assert.deepEqual(spilled(formula), [["#VALUE!"]], formula));
  });

  it("refuses a formula that calls back anywhere, though its answer is the range's on main too", () => {
    const around = "IFNA(A1:A2,5)";
    assert.equal(passesDecidingErrorsAround(around, "=IFNA(IFERROR(A1,A2):A2,5)"), true);
    assert.equal(passesDecidingErrorsAround(around, "=IFNA(IFERROR(A1,MAP(A2,LAMBDA(x,x))):A2,5)"), false);
  });

  it("keeps a calculated first unread where a reference call elsewhere is held back", () => {
    ["=IFNA(IFERROR(1/0,A1):A2,OFFSET(A1,0,0))", '=IFNA(IFERROR(1/0,A1):A2,INDIRECT("A1"))', "=IFNA(IFERROR(1/0,A1):A2,INDEX(A1:A2,1))"].forEach((formula) =>
      assert.deepEqual(spilled(formula), [["#VALUE!"]], formula),
    );
  });

  it("keeps a choosing call other than a catcher in the same place", () => {
    [
      ["=IFNA(IF(TRUE,A1):A2,5)", [["#VALUE!"]]],
      ["=IFNA(CHOOSE(1,A1):A2,5)", [["#VALUE!"]]],
    ].forEach(([formula, answer]) => assert.deepEqual(spilled(String(formula)), answer, String(formula)));
  });
});
