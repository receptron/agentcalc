// The flat readers of a call's kept value project it as the sheet's readers project a called table, without reading again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "../../src/engine/functions/index.ts";
import { operandKeeper, withComputedRanges } from "../../src/engine/computedRangeReads.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import type { EvaluatorContext } from "../../src/engine/evaluatorContext.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

const TABLE_CALL = "SEQUENCE(9)";
const KEPT_TABLE: FormulaValue = [
  [1, BLANK_ELEMENT, "x"],
  [true, "", 2],
];

const readAgain = (text: string): never => {
  throw new Error(`read ${text} again`);
};

/** A context whose every reader fails, so only kept values can answer. */
const failingContext: EvaluatorContext = {
  getCellValue: readAgain,
  getRangeValues: readAgain,
  getFilledRangeValues: readAgain,
  getRangeNumbersKeepingBlanks: readAgain,
  evaluateFormula: readAgain,
  evaluateValue: readAgain,
  evaluateKeepingBlanks: readAgain,
};

describe("a kept table read flat", () => {
  const readers = withComputedRanges(failingContext, new Map([[TABLE_CALL, KEPT_TABLE]]));

  it("drops only its blank elements for the filled-cells reader", () => assert.deepEqual(readers.getFilledRangeValues?.(TABLE_CALL), [1, "x", true, "", 2]));

  it("keeps only its numbers for the numeric readers", () => {
    assert.deepEqual(readers.getRangeNumbersKeepingBlanks?.(TABLE_CALL), [1, 2]);
    assert.deepEqual(readers.getRangeValues(TABLE_CALL), [1, 2]);
  });

  it("serves a one-cell value the lift probe kept for a deterministic operand", () => {
    const kept = new Map<string, FormulaValue>();
    operandKeeper("SUM", ["SEQUENCE(1)", "A1"], kept)("SEQUENCE(1)", [[5]]);
    assert.deepEqual(withComputedRanges(failingContext, kept).getFilledRangeValues?.("SEQUENCE(1)"), [5]);
  });
});
