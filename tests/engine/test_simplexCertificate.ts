// Whether a point or a ray satisfies a linear program as stated, both ways: what the certificate accepts and refuses.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isCertifiedPoint, isCertifiedRay, satisfiesRow } from "../../src/engine/functions/simplex-certificate-math.ts";
import { solveLinear, type LinearRow } from "../../src/engine/functions/simplex-math.ts";

const row = (coefficients: number[], op: LinearRow["op"], rhs: number): LinearRow => ({ coefficients, op, rhs });

describe("satisfiesRow", () => {
  it("meets each kind of row within its evaluation's rounding and no more", () => {
    assert.ok(satisfiesRow(row([1, 1], "<=", 2), [1, 1]));
    assert.ok(!satisfiesRow(row([1, 1], "<=", 2), [1, 1.000001]));
    assert.ok(satisfiesRow(row([1, 1], ">=", 2), [2, 0]));
    assert.ok(!satisfiesRow(row([1, 1], ">=", 2), [1, 0.999999]));
    assert.ok(satisfiesRow(row([0.1, 0.2], "=", 0.3), [1, 1]));
    assert.ok(!satisfiesRow(row([1, 0], "=", 1e10), [10000000005, 0]));
  });

  it("refuses a miss far below any fixed tolerance when it is past the rounding", () => {
    assert.ok(!satisfiesRow(row([1, 1e12], "<=", 1e6), [1e6 + 5e-9, 0]));
    assert.ok(satisfiesRow(row([1, 1e12], "<=", 1e6), [1e6, 0]));
  });

  it("cannot judge a product of nonzero operands that overflows or underflows to 0, and fails the row", () => {
    assert.ok(!satisfiesRow(row([1e-300, 1], "<=", 0), [1e-30, 0]));
    assert.ok(satisfiesRow(row([1e-300, 1], "<=", 0), [0, 0]));
    assert.ok(!satisfiesRow(row([1e308], "<=", Number.MAX_VALUE), [10]));
    assert.ok(!satisfiesRow(row([1], "=", Number.NaN), [1]));
  });

  it("forms the products as given, so a tiny coefficient beside a huge one still counts, and sums without overflow", () => {
    assert.ok(satisfiesRow(row([1e-20, 1e308], "=", 1), [1e20, 0]));
    assert.ok(!satisfiesRow(row([1e-20, 1e308], "=", 2), [1e20, 0]));
    assert.ok(satisfiesRow(row([1e308, 1e308], "<=", 1.5e308), [0.5, 0.5]));
  });

  it("meets a right side no finite point can pass", () => {
    assert.ok(satisfiesRow(row([1], "<=", Number.POSITIVE_INFINITY), [5]));
    assert.ok(satisfiesRow(row([1], ">=", Number.NEGATIVE_INFINITY), [5]));
    assert.ok(!satisfiesRow(row([1], "<=", Number.NEGATIVE_INFINITY), [5]));
  });
});

describe("isCertifiedPoint", () => {
  it("needs every value at 0 or more and every row met", () => {
    const rows = [row([1, 1e-12], "=", 0), row([0, 1], "<=", 2)];
    assert.ok(isCertifiedPoint(rows, [0, 0]));
    assert.ok(!isCertifiedPoint(rows, [-2e-12, 2]));
    assert.ok(!isCertifiedPoint([row([1], "<=", 1)], [-1e-30]));
    assert.ok(!isCertifiedPoint([row([1], "<=", 1)], [Number.NaN]));
    assert.ok(isCertifiedPoint([], [0, 3]));
  });
});

describe("isCertifiedRay", () => {
  it("accepts a direction that keeps every row and surely gains", () => {
    assert.ok(isCertifiedRay([row([1, -1], "<=", 3)], [1, 1], [1, 1]));
    assert.ok(isCertifiedRay([row([-1, 0], "<=", 3), row([-1e-12, 1], "=", 0)], [1, 1], [1, 1e-12]));
  });

  it("refuses a direction that breaks a row, however little, or does not surely gain", () => {
    assert.ok(!isCertifiedRay([row([1, -1], "<=", 3)], [1, 1], [1, 0]));
    assert.ok(!isCertifiedRay([row([1, -1], "=", 0), row([1, -0.999999999999], "<=", 0)], [0, 1], [1, 1]));
    assert.ok(!isCertifiedRay([row([1, 1e-12], "=", 0)], [0, 1], [0, 1]));
    assert.ok(!isCertifiedRay([], [1, -1], [1, 1]));
    assert.ok(!isCertifiedRay([], [0, 0], [1, 1]));
  });

  it("refuses a direction below 0, all zero, not finite, or whose terms underflow", () => {
    assert.ok(!isCertifiedRay([], [1, 1], [-1e-12, 1]));
    assert.ok(!isCertifiedRay([], [1, 1], [0, 0]));
    assert.ok(!isCertifiedRay([], [1, 1], [Number.NaN, 1]));
    assert.ok(!isCertifiedRay([], [1, 1], [Number.POSITIVE_INFINITY, 1]));
    assert.ok(!isCertifiedRay([row([1, -1e-30, 0], "=", 0), row([1e-300, 0, 1], "<=", 0)], [0, 1, 0], [1e-30, 1, 0]));
  });
});

describe("solveLinear where the second solve has no certificate", () => {
  type Op = LinearRow["op"];
  const optimumAt = (objective: number[], rows: [number[], Op, number][], x: number[]): void => {
    const result = solveLinear({ objective, rows: rows.map(([coefficients, op, rhs]) => row(coefficients, op, rhs)) });
    assert.ok(result.kind === "optimal", JSON.stringify(result));
    assert.deepEqual(result.x, x);
  };

  it("keeps the only feasible point against a gain bought below 0, or along a broken ray", () => {
    optimumAt(
      [0, 1e-12],
      [
        [[1, 1e-12], "=", 0],
        [[0, 1], "<=", 2],
      ],
      [0, 0],
    );
    optimumAt(
      [0, 1e-12],
      [
        [[1, 1e-12], "=", 0],
        [[0, -1], "<=", 1],
      ],
      [0, 0],
    );
    optimumAt(
      [0, 1e-12],
      [
        [[1, -1], "=", 0],
        [[1, -0.999999999999], "<=", 0],
      ],
      [0, 0],
    );
  });

  it("keeps the point where a product underflows, for a cap and for a ray", () => {
    const rows: [number[], Op, number][] = [
      [[1, -1e-30, 0], "=", 0],
      [[1e-300, 0, 1], "<=", 0],
    ];
    optimumAt([0, 1e-12, 0], [...rows, [[0, 1, 0], "<=", 1]], [0, 0, 0]);
    optimumAt([0, 1e-12, 0], [...rows, [[0, -1, 0], "<=", 1]], [0, 0, 0]);
  });

  it("keeps the tighter row's price where two rows nearly tie", () => {
    const result = solveLinear({ objective: [1e6, 0], rows: [row([1, 1e12], "<=", 1000000.000000005), row([1, 1e12], "<=", 1000000)] });
    assert.ok(result.kind === "optimal" && result.x[0] === 1e6, JSON.stringify(result));
    assert.deepEqual(
      result.prices?.rows.map((price) => price + 0),
      [0, 1e6],
    );
  });

  it("keeps infeasible for equalities that contradict by a share below the tolerance", () => {
    const equal = (rhs: number): LinearRow => row([1, 0], "=", rhs);
    const rows = [row([0, 1e-12], "<=", 1), row([0, 1e-12], "=", 1e-12), equal(1e10), equal(10000000005), equal(10000000005), equal(10000000005)];
    assert.deepEqual(solveLinear({ objective: [0, 0], rows }), { kind: "infeasible" });
  });
});
