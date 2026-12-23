// A choice that IFERROR or IFNA answers as a blank element is decided once when an argument is read as a reference
// (AGGREGATE's k): the blank the decision found is the reading, not the choice decided again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";

const COLUMN = [[1], [2], [3], [4]];
const BLANK_PICK = "INDEX(EXPAND({1;2},3,1,),3)";

/** The answer of `formula` below A1:A4 holding 1 to 4, `RAND()` answering `draws` in turn, and how many it answered. */
function drawnBelow(formula: string, draws: readonly number[]): { answer: CellValue; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const queue = [...draws];
  const drawn = { count: 0 };
  const scripted: FunctionDefinition = { ...rand, handler: () => ((drawn.count += 1), queue.shift() ?? 0) };
  functionRegistry.register(scripted);
  try {
    return { answer: valueBelow(COLUMN, formula), draws: drawn.count };
  } finally {
    functionRegistry.register(rand);
  }
}

describe("a catcher answering a blank element, read as AGGREGATE's k", () => {
  ["IFERROR", "IFNA"].forEach((catcher) => {
    const formula = `=AGGREGATE(14,4,A1:A4,${catcher}(IF(RAND()>0.2,${BLANK_PICK},1),9))`;
    it(`${formula} decides the blank once, and k is zero`, () => {
      assert.deepEqual(drawnBelow(formula, [0.9, 0.1]), { answer: "#NUM!", draws: 1 });
    });
    it(`${formula} decides a value once`, () => {
      assert.deepEqual(drawnBelow(formula, [0.1, 0.9]), { answer: 4, draws: 1 });
    });
  });
});

describe("a catcher answering a blank element, read otherwise", () => {
  const pins: readonly (readonly [string, CellValue])[] = [
    [`=AVERAGE(A1:A4,IFERROR(${BLANK_PICK},9))`, 2.5],
    [`=AGGREGATE(1,4,A1:A4,IFERROR(${BLANK_PICK},9))`, 2.5],
    [`=ISREF(IFERROR(${BLANK_PICK},9))`, false],
    [`=COUNTBLANK(IFERROR(${BLANK_PICK},9))`, 0],
    [`=AGGREGATE(15,6,A1:A4,IFERROR(${BLANK_PICK},9))`, "#NUM!"],
    ["=AGGREGATE(14,4,A1:A4,IFERROR(IF(TRUE,A6),9))", "#NUM!"],
  ];
  pins.forEach(([formula, expected]) => {
    it(`${formula} answers as on main`, () => {
      const answer = valueBelow([...COLUMN, [""], [""]], formula);
      assert.equal(typeof answer === "object" && answer !== null ? String(answer) : answer, expected);
    });
  });
});

describe("a catcher answering a blank cell a picker reaches, still a reference", () => {
  ["IFERROR", "IFNA"].forEach((catcher) => {
    ["TAKE(A6,1)", "DROP(A6,0)", "XLOOKUP(1,A1,A6)", "IF(TRUE,TAKE(A6,1),1)", 'INDIRECT("A6")'].forEach((picker) => {
      it(`${catcher}(${picker},9) keeps A6 as its reference`, () => {
        const below = (formula: string) => valueBelow([...COLUMN, [""], [""]], formula);
        assert.equal(below(`=ISREF(${catcher}(${picker},9))`), true);
        assert.equal(below(`=CELL("address",${catcher}(${picker},9))`), "$A$6");
        assert.equal(below(`=SHEET(${catcher}(${picker},9))`), 1);
      });
    });
  });
});
