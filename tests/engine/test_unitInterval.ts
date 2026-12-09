// Quantities an identity bounds (Cramér's V, Pearson's r, r²) stay within their interval though the
// formula rounds. Generated cases print their seed; rerun one with UNIT_INTERVAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withinSignedUnitInterval, withinUnitInterval } from "../../src/engine/functions/unitInterval.ts";
import { valuesOf } from "./formulaColumns.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";

const ULP_ABOVE_ONE = 1 + Number.EPSILON;
const ULP_BELOW_ONE = 1 - Number.EPSILON / 2;

describe("withinUnitInterval", () => {
  it("keeps a share inside [0, 1], the ends included", () => {
    [0, Number.MIN_VALUE, 0.25, ULP_BELOW_ONE, 1].forEach((share) => assert.equal(withinUnitInterval(share), share));
  });
  it("moves a share past either end to that end", () => {
    [ULP_ABOVE_ONE, 2, Number.POSITIVE_INFINITY].forEach((share) => assert.equal(withinUnitInterval(share), 1));
    [-Number.MIN_VALUE, -0.5, Number.NEGATIVE_INFINITY].forEach((share) => assert.equal(withinUnitInterval(share), 0));
  });
  it("leaves NaN undefined rather than making it a bound", () => {
    assert.ok(Number.isNaN(withinUnitInterval(Number.NaN)));
  });
});

describe("withinSignedUnitInterval", () => {
  it("keeps a coefficient inside [−1, 1], the ends included", () => {
    [-1, -ULP_BELOW_ONE, -0.5, 0, 0.5, ULP_BELOW_ONE, 1].forEach((r) => assert.equal(withinSignedUnitInterval(r), r));
  });
  it("moves a coefficient past either end to that end", () => {
    [ULP_ABOVE_ONE, 3, Number.POSITIVE_INFINITY].forEach((r) => assert.equal(withinSignedUnitInterval(r), 1));
    [-ULP_ABOVE_ONE, -3, Number.NEGATIVE_INFINITY].forEach((r) => assert.equal(withinSignedUnitInterval(r), -1));
  });
  it("leaves NaN undefined", () => {
    assert.ok(Number.isNaN(withinSignedUnitInterval(Number.NaN)));
  });
});

describe("the engine's bounded answers", () => {
  it("CRAMERS.V of a perfect association whose expected counts round is 1, not just above", () => {
    assert.equal(valuesOf(["=CRAMERS.V({0,2,2;1,0,0})"])[0], 1);
  });
  it("an imperfect CRAMERS.V and CORREL keep their value", () => {
    assert.ok(Math.abs(Number(valuesOf(["=CRAMERS.V({10,20;30,40})"])[0]) - 0.0890870806374748) < 1e-15);
    assert.equal(
      valuesOf(
        ["=CORREL(A1:A3,B1:B3)"],
        [
          [1, 2, 3],
          [1, 3, 2],
        ],
      )[0],
      0.5,
    );
  });
});

const baseSeed = Number(process.env["UNIT_INTERVAL_SEED"] ?? Date.now() % 1_000_000);
const CASES = 150;
const TENTHS = 10;

const tenths = (random: Random, span: number): number => Math.round((random() * 2 - 1) * span * TENTHS) / TENTHS;

// One-decimal data on an exact line: the sums of squares round though the fit is perfect.
function collinearColumns(random: Random): [number[], number[]] {
  const count = pick(random, [2, 3, 4, 6, 9]);
  const [slope, offset] = [tenths(random, 10) || 1, tenths(random, 100)];
  const xs = Array.from({ length: count }, () => tenths(random, 100));
  return [xs, xs.map((x) => slope * x + offset)];
}

function perfectlyAssociated(random: Random): number[][] {
  const columns = pick(random, [2, 3, 4, 5]);
  const rows = columns === 2 ? 2 : pick(random, [2, 3]);
  const owner = Array.from({ length: columns }, (_, column) => (column < rows ? column : Math.floor(random() * rows)));
  return Array.from({ length: rows }, (_, row) => owner.map((at) => (at === row ? 1 + Math.floor(random() * 9) : 0)));
}

const arrayOf = (table: readonly number[][]): string => `{${table.map((row) => row.join(",")).join(";")}}`;
const transposed = (table: readonly number[][]): number[][] => (table[0] ?? []).map((_, column) => table.map((row) => row[column] ?? 0));
// Column B doubles column A, so LINEST over both drops one as collinear.
const bounded = (count: number): string[] => {
  const [xs, both, ys] = [`A1:A${count}`, `A1:B${count}`, `C1:C${count}`];
  return [
    `=ABS(CORREL(${xs},${ys}))`,
    `=ABS(PEARSON(${xs},${ys}))`,
    `=RSQ(${ys},${xs})`,
    ...[xs, both].flatMap((x) => [`=INDEX(LINEST(${ys},${x},TRUE,TRUE),3,1)`, `=INDEX(LINEST(${ys},${x},FALSE,TRUE),3,1)`]),
  ];
};

describe(`generated bounded answers (seed ${baseSeed}; rerun with UNIT_INTERVAL_SEED=${baseSeed})`, () => {
  it("|CORREL|, RSQ and LINEST's r² of collinear data are at most 1", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const [xs, ys] = collinearColumns(random);
      const formulas = bounded(xs.length);
      valuesOf(formulas, [xs, xs.map((x) => 2 * x), ys]).forEach((value, at) =>
        assert.ok(typeof value !== "number" || value <= 1, `case ${index} ${formulas[at]} ${String(value)}`),
      );
    });
  });
  it("CRAMERS.V of a perfectly associated table, and of its transpose, is exactly 1; Yates' correction only lowers it", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const table = perfectlyAssociated(random);
      const formulas = [`=CRAMERS.V(${arrayOf(table)})`, `=CRAMERS.V(${arrayOf(transposed(table))})`, `=CRAMERS.V(${arrayOf(table)},TRUE)`];
      const [plain, ofTranspose, corrected] = valuesOf(formulas).map(Number);
      assert.ok(plain === 1 && ofTranspose === 1, `case ${index} ${arrayOf(table)} ${plain} ${ofTranspose}`);
      assert.ok(corrected >= 0 && corrected <= plain, `case ${index} ${arrayOf(table)} corrected ${corrected}`);
    });
  });
});
