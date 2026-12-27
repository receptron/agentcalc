// OFFSET whose base is a drawn table (a calculation that draws and can answer no reference) answers the base's error, or
// #VALUE!, drawn once in the call's own turn, as the same base drawing nothing answers, in the cell formulas
// permittedOffsetFormula.ts lists. Every other formula reads it as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { answerWithNames } from "./formulaAnswers.ts";
import { isPermittedOffsetFormula } from "../../src/engine/permittedOffsetFormula.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellFormulaDepth } from "../../src/engine/drawingOffsetBase.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** `formula` with each RAND() replaced by a call answering alike. */
const drawless = (formula: string): string => formula.replaceAll("RAND()", "ABS(0.4)");

const O = "OFFSET(RAND()/0,0,0)";
const V = "OFFSET(RAND(),0,0)";

describe("in a permitted formula it answers as the base drawing nothing does, drawn once", () => {
  const cases: readonly (readonly [string, unknown, number])[] = [
    [O, "#DIV/0!", 1],
    [`ROWS(${O})`, "#DIV/0!", 1],
    [`COLUMNS(${O})`, "#DIV/0!", 1],
    [`COUNTIF(${O},1)`, "#DIV/0!", 1],
    [`COUNTBLANK(${O})`, "#DIV/0!", 1],
    [V, "#VALUE!", 1],
    ["OFFSET(NA()+RAND(),0,0)", "#N/A", 0],
    [`OFFSET(${O},0,0)`, "#DIV/0!", 1],
    [`OFFSET(OFFSET(${O},0,0),0,0)`, "#DIV/0!", 1],
    [`SUMIF(OFFSET(${O},0,0),1,#REF!)`, "#DIV/0!", 1],
    [`SUMIF(${O},A1,B1)`, "#DIV/0!", 1],
    [`ISREF(${O})`, false, 1],
    ['OFFSET(RAND()/"0",0,0)', "#DIV/0!", 1],
    ['SUMIF(OFFSET(RAND()/"0",0,0),1,#REF!)', "#DIV/0!", 1],
  ];
  cases.forEach(([formula, expected, draws]) => {
    it(formula, () => {
      assert.deepEqual(measured(formula), [expected, draws]);
      assert.equal(measured(drawless(formula))[0], expected);
    });
  });
  // 0.3 - 0.8 is negative, so SQRT fails only with the draws taken in written order (reversed, it answers a value).
  it("draws a base's two draws in written order, with four or five arguments", () => {
    ["SUMIF(OFFSET(SQRT(RAND()-RAND()),0,0,1,1),1,#REF!)", "SUMIF(OFFSET(SQRT(RAND()-RAND()),0,0,1),1,#REF!)"].forEach((formula) =>
      assert.deepEqual(measured(formula), ["#NUM!", 2], formula),
    );
  });

  it("answers RANDARRAY(0)'s #CALC!, drawn once, before a later range error", () => {
    ["OFFSET(RANDARRAY(0),0,0)", "SUMIF(OFFSET(RANDARRAY(0),0,0),1,#REF!)", "AVERAGEIF(OFFSET(RANDARRAY(0),0,0),1,#REF!)"].forEach((formula) =>
      assert.deepEqual(measured(formula), ["#CALC!", 1], formula),
    );
  });
});

describe("outside the permitted formulas it reads as before", () => {
  // Each answer and draw count is main's: a wrapper, another draw, a second computed argument or a deciding base each
  // bring a reading order of their own (#698, #704, #817).
  const AS_BEFORE: readonly (readonly [string, unknown, number])[] = [
    [`SUM(${O})`, "#VALUE!", 0],
    [`IFERROR(${O},RAND())`, 0.3, 1],
    [`IFERROR(${O}+1,RAND())`, 0.3, 1],
    [`COUNT(${O})`, 0, 0],
    [`SUM(NA(),${O})`, "#N/A", 0],
    [`NA()+${O}+{1,2}`, "#N/A", 0],
    [`ROWS(IF(${O},1,2))`, "#VALUE!", 0],
    [`COUNTIF(${O},{1,2})`, "#VALUE!", 0],
    [`SUMIF(${V},1,${V})`, "#VALUE!", 0],
    [`SUMIF(${V},RAND(),#REF!)`, "#VALUE!", 0],
    [`SUM(SUMIF(${V},1,#REF!))`, "#VALUE!", 0],
    ["ROWS(OFFSET(IF(RAND()<0.5,1/0,NA()),0,0))", "#VALUE!", 1],
    ["OFFSET(RAND()/0,RAND(),0)", "#VALUE!", 0],
    [`SUM(A1:${O})`, "#VALUE!", 0],
    [`IFERROR(A1:${O},RAND())`, 0.3, 1],
    ["SUM(OFFSET(SQRT(0.5-RAND()),0,0),INDIRECT(RAND()))", "#VALUE!", 1],
    ["ISREF(OFFSET(XLOOKUP(1,A1:A3,B1:B3,RAND()),0,0))", true, 0],
    [`COUNTIF(${O},A1:A2)`, "#VALUE!", 0],
    [`SUMIF(${O},A1:A2,#REF!)`, "#VALUE!", 0],
    [`COUNTIF(${O},${O})`, "#VALUE!", 0],
    [`OFFSET(${O},${O},0)`, "#VALUE!", 0],
    [`(SUMIF(${O},1,#REF!))`, "#VALUE!", 0],
    [`XLOOKUP(1,${O},#REF!)`, "#VALUE!", 0],
    [`VLOOKUP(1,${O},#REF!)`, "#VALUE!", 0],
    [`MATCH(1,${O},"x")`, "#VALUE!", 0],
    [`INDEX(${O},1,1,1)`, "#VALUE!", 0],
    ["OFFSET(RAND()/0,-1,0)", "#VALUE!", 0],
    ["SUMIF(OFFSET(RAND()/ISOMITTED(1),0,0),1,#REF!)", "#VALUE!", 0],
    ["AVERAGEIF(OFFSET(RAND()/ISOMITTED(1),0,0),1,#REF!)", "#VALUE!", 0],
    [`SUMIF(${O},1,A1:A2 B1:B2)`, "#VALUE!", 0],
    [` SUMIF(${O},1,#REF!)`, "#VALUE!", 0],
    [`SUMIF(${O},1,#REF!) `, "#VALUE!", 0],
    [` AVERAGEIF(${O},1,#REF!)`, "#VALUE!", 0],
    [`AVERAGEIF(${O},1,#REF!) `, "#VALUE!", 0],
    ["OFFSET(RAND()/(A1-1),0,0)", "#VALUE!", 0],
  ];
  it("answers and draws as main does", () => {
    const differing = AS_BEFORE.filter(([formula, answered, draws]) => JSON.stringify(measured(formula)) !== JSON.stringify([answered, draws]));
    assert.deepEqual(differing, []);
  });
});

describe("a defined name in the formula", () => {
  const names = [
    { name: "MyOffset", refersTo: `=${O}` },
    { name: "π", refersTo: "=0" },
    { name: "ZZZ1", refersTo: "=0" },
  ];
  it("reads it as before, without drawing", () => {
    ["=ROWS(MyOffset)", "=OFFSET(RAND()/π,0,0)", "=SUMIF(OFFSET(RAND()/π,0,0),1,#REF!)", "=OFFSET(RAND()/ZZZ1,0,0)", `=SUMIF(${O},1,ZZZ1)`].forEach(
      (formula) => {
        const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answerWithNames(formula, names));
        assert.deepEqual([answered, draws], ["#VALUE!", 0], formula);
      },
    );
  });
});

describe("isPermittedOffsetFormula", () => {
  it("permits the OFFSET call alone, nested, or first in a listed reader beside written values and cells", () => {
    [
      O,
      `=${O}`,
      `OFFSET(${O},1,A1)`,
      "OFFSET(SQRT(0.5-RAND())*2+1E5,0,0)",
      "OFFSET(NA()+RAND()+TRUE,0,0)",
      `ROWS(${O})`,
      `ISREF(${O})`,
      `COUNTIF(${O},"x")`,
      `SUMIF(${O},"x",#REF!)`,
      `AVERAGEIF(${O},1,$B$2)`,
    ].forEach((formula) => assert.equal(isPermittedOffsetFormula(formula), true, formula));
  });
  it("refuses a wrapper, a bracket, a range, a second computed argument, a lookup, a drawing move and a deciding base", () => {
    [
      "",
      "RAND()",
      `SUM(${O})`,
      `${O}+1`,
      `(${O})`,
      `(SUMIF(${O},1,#REF!))`,
      `IFERROR(${O},1)`,
      `SUMIF(${O},1,${O})`,
      `COUNTIF(${O},${O})`,
      `OFFSET(${O},${O},0)`,
      `COUNTIF(${O},{1,2})`,
      `COUNTIF(${O},A1:A2)`,
      `COUNTIF(${O},RAND())`,
      `COUNTIF(1,${O})`,
      `XLOOKUP(1,${O},#REF!)`,
      `MATCH(1,${O})`,
      `INDEX(${O},1)`,
      `COUNTIFS(${O},1)`,
      "OFFSET(RAND()/0,RAND(),0)",
      "OFFSET(RAND()/0,-1,0)",
      "OFFSET(RAND()/0,0)",
      "OFFSET(IF(RAND()<0.5,1/0,NA()),0,0)",
      "OFFSET(INDEX(RAND(),1),0,0)",
      "OFFSET(RAND()/ISOMITTED(1),0,0)",
      "OFFSET(RAND()/x,0,0)",
      "OFFSET(RAND()/Sheet2!A1,0,0)",
      "OFFSET(RAND()/A1,0,0)",
      "OFFSET(RAND()/π,0,0)",
      ` ${O}`,
      `${O} `,
      "OFFSET(RAND()+A1:A2,0,0)",
      "OFFSET(RAND()+{1},0,0)",
      `ROWS(${O},1)`,
      `INDIRECT(${O})`,
    ].forEach((formula) => assert.equal(isPermittedOffsetFormula(formula), false, formula));
  });
});

// Main answers this chain; a wrapper kept on the stack per cell ran out of stack first.
const CHAIN_CELLS = 280;
const chainedSheet = (formulaAt: (row: number) => string): CellValue => {
  const data = Array.from({ length: CHAIN_CELLS + 1 }, (_, row) => [{ v: row === CHAIN_CELLS ? 7 : formulaAt(row) }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[0]?.[0];
};

describe("a chain of cells each reading the next", () => {
  it("through OFFSET reaches the last cell's value", () => {
    assert.equal(
      chainedSheet((row) => `=OFFSET(B${row + 1},1,-1)`),
      7,
    );
  });
  it("through INDIRECT reaches the last cell's value", () => {
    assert.equal(
      chainedSheet((row) => `=INDIRECT("A${row + 2}")`),
      7,
    );
  });
  it("leaves no cell's permission behind, through OFFSET or INDIRECT", () => {
    chainedSheet((row) => `=OFFSET(B${row + 1},1,-1)`);
    chainedSheet((row) => `=INDIRECT("A${row + 2}")`);
    assert.equal(cellFormulaDepth(), 0);
  });
});

/** How many cell formulas were under evaluation at each RAND a sheet whose first row is `row` drew. */
function depthsAtDraws(row: readonly string[]): number[] {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand !== undefined);
  const depths: number[] = [];
  functionRegistry.register({ ...rand, handler: () => (depths.push(cellFormulaDepth()), 0.5) });
  try {
    new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [row.map((v) => ({ v }))] }]);
  } finally {
    functionRegistry.register(rand);
  }
  return depths;
}

describe("a cell reading another cell while it is evaluated", () => {
  // The child is evaluated inside the parent: its own permission sits above the parent's and is cut back when it is
  // done, so the parent's draw after it is read at the parent's depth, whatever the child answered.
  const CHILDREN: readonly (readonly [string, number[]])[] = [
    ["=OFFSET(RAND()/0,0,0)", [2, 1]],
    ["=RAND()/0", [2, 1]],
    ["=FOO(1)", [1]],
    ["=SUM(", [1]],
  ];
  it("draws the parent's RAND at the parent's depth after each child, and leaves none behind", () => {
    const measured = CHILDREN.map(([child]) => depthsAtDraws(["=IFERROR(B1,0)+RAND()", child]));
    assert.deepEqual(
      measured,
      CHILDREN.map(([, depths]) => depths),
    );
    assert.equal(cellFormulaDepth(), 0);
  });
});
