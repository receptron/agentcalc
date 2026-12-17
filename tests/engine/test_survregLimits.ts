// SURVREG's documented limits that are pinned at the answers they give, not at the maximum's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { nearRelative, numberAt } from "./survregAnswers.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const MIDDLE = 1598;
const FAR = 3e8;

/** Events at 0.5 with covariates ±1, events at 1 at 0, and a censored pair at ±FAR. */
const farCensoredCohort = (censoredAt: number): StoredCellValue[][] => [
  [0.5, 1, -1],
  [0.5, 1, 1],
  ...Array.from({ length: MIDDLE }, (): StoredCellValue[] => [1, 1, 0]),
  [censoredAt, 0, -FAR],
  [censoredAt, 0, FAR],
];

const weibullOf = (rows: StoredCellValue[][]) => spilledBeside(`=SURVREG(A1:A${rows.length}, B1:B${rows.length}, C1:C${rows.length}, "weibull")`, rows);

// The underflow limit: a subject whose law terms underflow to 0 adds nothing to the curvature, even where their
// product with its covariates would be representable (slope errors past about 1e149).
describe("the underflow limit: law terms that underflow before the covariates multiply them", () => {
  it("answers #NUM! where the censored pair's e^u underflows (the maximum's slope error is about 2.003e150)", () => {
    assert.deepEqual(weibullOf(farCensoredCohort(0.5239496191875346)), [["#NUM!"]]);
  });

  it("answers from the partly underflowed terms just inside (the maximum's slope error is about 2.711e149)", () => {
    const table = weibullOf(farCensoredCohort(0.5257686404970034));
    assert.equal(numberAt(table, 1, 1), 0, "slope, by symmetry");
    nearRelative(numberAt(table, 1, 2), 2.7701963357750523e149, 1e-8, "slope error");
  });
});
