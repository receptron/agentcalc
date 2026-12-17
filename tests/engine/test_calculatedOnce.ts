/** `calculatingOnce`: the argument it holds is calculated at its first read and answered from it after, a failure
 *  included; any other argument is calculated each time it is read. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculatingOnce } from "../../src/engine/calculatedOnce.ts";
import { divZeroError, isFormulaError } from "../../src/engine/formulaError.ts";
import type { FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** A context whose calculation of `formula` answers `answers(formula, n)` on its n-th read, and the reads it saw. */
function countingContext(answers: (formula: string, read: number) => CellValue): { context: FunctionContext; reads: string[] } {
  const reads: string[] = [];
  const context: FunctionContext = {
    functionName: "TEST",
    getCellValue: () => 0,
    getRangeValues: () => [],
    evaluateFormula: (formula) => {
      reads.push(formula);
      return answers(formula, reads.filter((read) => read === formula).length);
    },
  };
  return { context, reads };
}

describe("calculatingOnce", () => {
  it("answers every read of its argument from the first calculation", () => {
    const { context, reads } = countingContext((_, read) => read);
    const once = calculatingOnce(context, "RAND()");
    assert.deepEqual([once.evaluateFormula("RAND()"), once.evaluateFormula("RAND()"), once.evaluateFormula("RAND()")], [1, 1, 1]);
    assert.deepEqual(reads, ["RAND()"]);
  });
  it("throws the first calculation's failure at every read, without calculating again", () => {
    const failure = divZeroError();
    const { context, reads } = countingContext(() => {
      throw failure;
    });
    const once = calculatingOnce(context, "1/0");
    assert.throws(
      () => once.evaluateFormula("1/0"),
      (thrown) => thrown === failure,
    );
    assert.throws(
      () => once.evaluateFormula("1/0"),
      (thrown) => thrown === failure,
    );
    assert.deepEqual(reads, ["1/0"]);
    assert.ok(isFormulaError(failure));
  });
  it("calculates any other argument each time it is read, as the context does", () => {
    const { context, reads } = countingContext((_, read) => read);
    const once = calculatingOnce(context, "A1");
    assert.deepEqual([once.evaluateFormula("B1"), once.evaluateFormula("B1"), once.evaluateFormula(" A1")], [1, 2, 1]);
    assert.deepEqual(reads, ["B1", "B1", " A1"]);
  });
  it("holds nothing for an argument left out, and an answer of each kind as it is", () => {
    const { context } = countingContext((formula) => (formula === "T" ? true : formula === "S" ? "word" : 0));
    const unheld = calculatingOnce(context, undefined);
    assert.equal(unheld.evaluateFormula("T"), true);
    assert.equal(calculatingOnce(context, "S").evaluateFormula("S"), "word");
    assert.equal(calculatingOnce(context, "N").evaluateFormula("N"), 0);
  });
  it("does not hold a read made through the context it was made from", () => {
    const { context, reads } = countingContext((_, read) => read);
    calculatingOnce(context, "A1").evaluateFormula("A1");
    assert.equal(context.evaluateFormula("A1"), 2);
    assert.deepEqual(reads, ["A1", "A1"]);
  });
});
