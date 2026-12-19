/** A group test's computed last argument, a word or a detail flag, is evaluated once (#102). */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

const GROUP_TESTS = [
  "DUNN.TEST",
  "CONOVER.TEST",
  "DUNNETT.TEST",
  "LEVENE.TEST",
  "FLIGNER.TEST",
  "ANOVA.TEST",
  "ANOVA.TABLE",
  "KRUSKAL.TEST",
  "BARTLETT.TEST",
  "FRIEDMAN.TEST",
];

/** Last arguments as a formula computes them, with the value each gives. */
const COMPUTED_LASTS: readonly (readonly [string, CellValue])[] = [
  ['LOWER("MEAN")', "mean"],
  ['LOWER("NO SUCH WORD")', "no such word"],
  ["NOT(FALSE)", true],
  ["NOT(TRUE)", false],
];

/** How many times `name` evaluates its last argument `last`, with three groups of numbers before it. */
function evaluationsOfLast(name: string, [last, value]: readonly [string, CellValue]): number {
  const evaluated: string[] = [];
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 1,
    getRangeValues: () => [1, 2, 3, 5],
    evaluateFormula: (formula) => {
      evaluated.push(formula);
      return formula === last ? value : 1;
    },
  };
  functionRegistry.get(name)?.handler(["A1:A4", "B1:B4", "C1:C4", last], context);
  return evaluated.filter((formula) => formula === last).length;
}

describe("group tests read a computed last argument once", () => {
  GROUP_TESTS.forEach((name) => {
    COMPUTED_LASTS.forEach((last) => {
      it(`${name}(…, ${last[0]})`, () => {
        assert.equal(evaluationsOfLast(name, last), 1);
      });
    });
  });
});
