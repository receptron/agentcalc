// Excel's cancellation snap in SUM-style sums (src/engine/cancellationSnap.ts), and the generated
// check: over value lists mixing huge, tiny and cancelling values, SUM equals a left-to-right sum whose
// final addition is snapped by an independently written rule, AVERAGE and AVERAGEA that sum over the
// count (a subnormal quotient read as 0, as Excel's division holds none), and the sums Excel never snaps (SUMPRODUCT, SUMIF) the plain sum. Rerun with SNAP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { snappedAddition, snappedSum } from "../../src/engine/cancellationSnap.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { generatedValueList, independentlySnappedSum, plainSum } from "./cancellingLists.ts";
import { seededRandom } from "./seededRandom.ts";

const ULP_OF_ONE = 2 ** -52;
const SMALLEST_NORMAL = 2 ** -1022;

/** `sum` / `count`, 0 when the quotient is subnormal. */
const flushedQuotient = (sum: number, count: number): number => {
  const quotient = sum / count;
  return Math.abs(quotient) < SMALLEST_NORMAL ? 0 : quotient;
};

describe("snappedAddition", () => {
  it("answers 0 under 8 ulps of the left operand and keeps exactly 8", () => {
    assert.equal(snappedAddition(1 + 7 * ULP_OF_ONE, -1), 0);
    assert.equal(snappedAddition(1 + 8 * ULP_OF_ONE, -1), 8 * ULP_OF_ONE);
    assert.equal(snappedAddition(1, -(1 + 8 * ULP_OF_ONE)), -8 * ULP_OF_ONE);
    assert.equal(snappedAddition(10000000000000002, -1e16), 0);
  });

  it("measures the ulp in the left operand's binade, not the right's", () => {
    const lower = 2 - 2 ** -51;
    const upper = 2 + 5 * 2 ** -51;
    assert.equal(snappedAddition(lower, -upper), -6 * 2 ** -51);
    assert.equal(snappedAddition(-upper, lower), 0);
  });

  it("scales down to the smallest magnitudes", () => {
    assert.equal(snappedAddition(1e-290 + 7 * 2 ** -1016, -1e-290), 0);
    assert.equal(snappedAddition(1e-290 + 8 * 2 ** -1016, -1e-290), 8 * 2 ** -1016);
    assert.equal(snappedAddition(2 ** -973 * (1 + 2 ** -50), -(2 ** -973)), 0);
  });

  it("keeps a result that does not cancel, and one from a left operand of 0", () => {
    assert.equal(snappedAddition(0.5, 0.25), 0.75);
    assert.equal(snappedAddition(0, Number.MIN_VALUE), Number.MIN_VALUE);
    assert.equal(snappedAddition(0, -3), -3);
  });

  it("passes non-finite operands and results through", () => {
    assert.equal(snappedAddition(Infinity, 1), Infinity);
    assert.ok(Number.isNaN(snappedAddition(Infinity, -Infinity)));
    assert.ok(Number.isNaN(snappedAddition(Number.NaN, 1)));
    assert.equal(snappedAddition(Number.MAX_VALUE, Number.MAX_VALUE), Infinity);
  });
});

describe("snappedSum", () => {
  it("snaps only the final addition", () => {
    assert.equal(snappedSum([1.3, 1e16, -1e16]), 0);
    assert.equal(snappedSum([1.3, 1e16, -1e16, 0]), 2);
    assert.equal(snappedSum([2 ** 53, 12, -(2 ** 53), 100]), 112);
    assert.equal(snappedSum([2, 1e16, -1e16, 1e-15]), 2.000000000000001);
  });

  it("is 0 over nothing and the value itself over one", () => {
    assert.equal(snappedSum([]), 0);
    assert.equal(snappedSum([-4.5]), -4.5);
  });
});

/** What `formula` answers in B1 beside `column` in column A. */
function answerBeside(column: readonly number[], formula: string): CellValue {
  const data = column.map((value, row) => [{ v: value }, { v: row === 0 ? formula : "" }]);
  return cellAt(new SpreadsheetEngine().calculate({ name: "S", data }).data, 0, 1);
}

const baseSeed = Number(process.env.SNAP_SEED ?? Date.now() % 1_000_000);
const LISTS = 150;

describe(`generated value lists (SNAP_SEED=${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const lists = Array.from({ length: LISTS }, () => generatedValueList(random));

  it("SUM, and SUBTOTAL 9 through it, snap the final addition by the independent rule", () => {
    lists.forEach((values) => {
      const range = `A1:A${values.length}`;
      const expected = independentlySnappedSum(values);
      const label = JSON.stringify(values);
      if (!Number.isFinite(expected)) return;
      assert.equal(answerBeside(values, `=SUM(${range})`), expected, `SUM ${label}`);
      assert.equal(answerBeside(values, `=SUBTOTAL(9,${range})`), expected, `SUBTOTAL ${label}`);
    });
  });

  it("AVERAGE and AVERAGEA divide that sum by the count, flushing a subnormal quotient", () => {
    lists.forEach((values) => {
      const range = `A1:A${values.length}`;
      const sum = independentlySnappedSum(values);
      const allAlike = values.every((value) => value === values[0]);
      if (!Number.isFinite(sum) || allAlike) return;
      const label = JSON.stringify(values);
      const mean = flushedQuotient(sum, values.length);
      assert.equal(answerBeside(values, `=AVERAGE(${range})`), mean, `AVERAGE ${label}`);
      assert.equal(answerBeside(values, `=AVERAGEA(${range})`), mean, `AVERAGEA ${label}`);
    });
  });

  it("SUMPRODUCT and SUMIF keep the plain sum", () => {
    lists.forEach((values) => {
      const range = `A1:A${values.length}`;
      const plain = plainSum(values);
      if (!Number.isFinite(plain)) return;
      const label = JSON.stringify(values);
      assert.equal(answerBeside(values, `=SUMPRODUCT(${range})`), plain === 0 ? 0 : plain, `SUMPRODUCT ${label}`);
      assert.equal(answerBeside(values, `=SUMIF(${range},"<>x")`), plain === 0 ? 0 : plain, `SUMIF ${label}`);
    });
  });
});
