// THEILSLOPES and SIEGELSLOPES: the issue's example from scipy 1.18.1, the arguments, the pure rules,
// and generated properties (seed printed; ROBUST_SLOPES_SEED reruns one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { SIEGEL_METHODS, pairSlopes, scipyMedian, siegel, theilSen } from "../../src/engine/functions/robust-slopes-math.ts";
import { MAX_ROBUST_POINTS } from "../../src/engine/functions/robust-slopes.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const ISSUE_X = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const ISSUE_Y = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1, 40.0, 20.2];

/** What `formula` spills beside y down column A and x down column B. */
const spilled = (formula: string, ys: readonly StoredCellValue[], xs: readonly StoredCellValue[]): CellValue[][] =>
  spilledBeside(
    formula,
    Array.from({ length: Math.max(ys.length, xs.length) }, (_, row) => [ys[row] ?? "", xs[row] ?? ""]),
  );

const theil = (ys: readonly StoredCellValue[], xs: readonly StoredCellValue[], option = ""): CellValue[][] =>
  spilled(`=THEILSLOPES(A1:A${ys.length},B1:B${xs.length}${option})`, ys, xs);
const siegelAnswer = (ys: readonly StoredCellValue[], xs: readonly StoredCellValue[], option = ""): CellValue[][] =>
  spilled(`=SIEGELSLOPES(A1:A${ys.length},B1:B${xs.length}${option})`, ys, xs);

describe("THEILSLOPES and SIEGELSLOPES on the issue's example (scipy 1.18.1)", () => {
  it("THEILSLOPES spills a header, then slope, intercept and the confidence limits", () => {
    assert.deepEqual(theil(ISSUE_Y, ISSUE_X), [
      ["slope", "intercept", "low_slope", "high_slope"],
      [2.02, 0.03999999999999915, 1.98, 2.1999999999999997],
    ]);
  });

  it("alpha moves the limits and above or below 0.5 names the same interval", () => {
    assert.deepEqual(theil(ISSUE_Y, ISSUE_X, ",0.5")[1], [2.02, 0.03999999999999915, 2.0000000000000004, 2.05]);
    assert.deepEqual(theil(ISSUE_Y, ISSUE_X, ",0.05"), theil(ISSUE_Y, ISSUE_X, ",0.95"));
  });

  it("SIEGELSLOPES spills slope and intercept, hierarchical by default or separate in any case", () => {
    assert.deepEqual(siegelAnswer(ISSUE_Y, ISSUE_X), [
      ["slope", "intercept"],
      [2.02, 0],
    ]);
    assert.deepEqual(siegelAnswer(ISSUE_Y, ISSUE_X, ',"Separate"')[1], [2.02, -0.02999999999999936]);
    assert.deepEqual(siegelAnswer(ISSUE_Y, ISSUE_X, ',"HIERARCHICAL"'), siegelAnswer(ISSUE_Y, ISSUE_X));
  });

  it("leaves out pairs with equal x, as scipy: ties in x", () => {
    assert.deepEqual(theil([1, 2, 3, 4], [1, 1, 2, 2])[1], [2, -0.5, 1, 3]);
    assert.deepEqual(siegelAnswer([1, 2, 3, 4], [1, 1, 2, 2])[1], [2, -0.5]);
  });
});

describe("THEILSLOPES' and SIEGELSLOPES' arguments", () => {
  it("is #DIV/0! when every x is equal or there is one point", () => {
    assert.deepEqual(theil([1, 2, 3], [1, 1, 1]), [["#DIV/0!"]]);
    assert.deepEqual(siegelAnswer([1, 2, 3], [1, 1, 1]), [["#DIV/0!"]]);
    assert.deepEqual(theil([1], [1]), [["#DIV/0!"]]);
  });

  it("pairs blanks and text by position as SLOPE does, and answers an error in either range", () => {
    assert.deepEqual(theil([1, "", 3, "a", 5], [1, 2, 2, 4, 3]), theil([1, 3, 5], [1, 2, 3]));
    assert.deepEqual(siegelAnswer([1, 2, "=NA()"], [1, 2, 3]), [["#N/A"]]);
    assert.deepEqual(theil([1, 2, 3], [1, 2]), [["#N/A"]]);
  });

  it("takes an alpha whose half underflows as ndtri(0), the widest limits, as alpha 1E-300 gives them (scipy raises)", () => {
    assert.deepEqual(theil([1, 2, 4, 7], [0, 1, 2, 3], ",5E-324")[1], [2, 0, 1, 3]);
    assert.deepEqual(theil([1, 2, 4, 7], [0, 1, 2, 3], ",1E-300")[1], [2, 0, 1, 3]);
  });

  it("refuses an alpha not strictly between 0 and 1 and an unknown method", () => {
    [",0", ",1", ",-0.5", ",2"].forEach((alpha) => assert.deepEqual(theil(ISSUE_Y, ISSUE_X, alpha), [["#NUM!"]], alpha));
    assert.deepEqual(theil(ISSUE_Y, ISSUE_X, ',"x"'), [["#VALUE!"]]);
    assert.deepEqual(siegelAnswer(ISSUE_Y, ISSUE_X, ',"joint"'), [["#VALUE!"]]);
  });

  it("answers #N/A for a confidence limit when ties make Sen's variance negative, as scipy's NaN", () => {
    assert.deepEqual(theil([4, 4, 4], [1, 1, 2])[1], [-0, 4, "#N/A", "#N/A"]);
  });

  it(`is #NUM! past ${MAX_ROBUST_POINTS} points`, () => {
    const many = Array.from({ length: MAX_ROBUST_POINTS + 1 }, (_, index) => index);
    assert.deepEqual(theil(many, many), [["#NUM!"]]);
  });
});

describe("the robust-slopes rules", () => {
  it("takes scipy's median: the middle value, or halfway between the two middle values", () => {
    assert.equal(scipyMedian([3, 1, 2]), 2);
    assert.equal(scipyMedian([4, 1, 3, 2]), 2.5);
    assert.equal(scipyMedian([7]), 7);
  });

  it("takes one slope per pair with different x", () => {
    assert.deepEqual(pairSlopes([1, 2, 4], [0, 1, 1]), [1, 3]);
  });

  it("is #DIV/0! with no pair of different x", () => {
    assert.equal(theilSen([1, 2], [3, 3], 0.95), DIV_ZERO_ERROR);
    assert.equal(siegel([1, 2], [3, 3], "hierarchical"), DIV_ZERO_ERROR);
  });
});

const TRIALS = 100;
const baseSeed = Number(process.env["ROBUST_SLOPES_SEED"] ?? Date.now() % 1_000_000);
console.log(`ROBUST_SLOPES_SEED=${baseSeed}`);

/** Distinct whole-number x (so slopes of an exact line are exact) and their count. */
const drawnXs = (random: Random): number[] => {
  const count = 2 + Math.floor(random() * 20);
  const xs = Array.from({ length: count }, (_, index) => index * (1 + Math.floor(random() * 3)));
  return xs
    .map((x) => ({ x, key: random() }))
    .toSorted((a, b) => a.key - b.key)
    .map(({ x }) => x);
};

describe("the robust lines over generated points", () => {
  it("recover an exact line with whole slope and intercept, by both rules", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const xs = drawnXs(random);
      const [slope, intercept] = [Math.round(random() * 10) - 5, Math.round(random() * 20) - 10];
      const ys = xs.map((x) => intercept + slope * x);
      const line = theilSen(ys, xs, 0.95);
      assert.ok("slope" in line && line.slope === slope && line.intercept === intercept, `seed ${baseSeed}: ${xs.join(",")}`);
      SIEGEL_METHODS.forEach((method) => {
        const fitted = siegel(ys, xs, method);
        // === rather than deepEqual: a flat line's slope may be -0, as scipy's is.
        assert.ok("slope" in fitted && fitted.slope === slope && fitted.intercept === intercept, `seed ${baseSeed} ${method}: ${xs.join(",")}`);
      });
    });
  });

  it("put the Theil-Sen slope within its confidence limits, the narrower alpha inside the wider", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const xs = drawnXs(random);
      const ys = xs.map((x) => 2 * x + (random() - 0.5) * 10);
      const [wide, narrow] = [theilSen(ys, xs, 0.99), theilSen(ys, xs, 0.5)];
      if (!("slope" in wide) || !("slope" in narrow)) return assert.fail(`seed ${baseSeed}: no line`);
      assert.ok(
        wide.lowSlope <= narrow.lowSlope && narrow.lowSlope <= wide.slope && wide.slope <= narrow.highSlope && narrow.highSlope <= wide.highSlope,
        `seed ${baseSeed}: ${xs.join(",")}`,
      );
    });
  });
});
