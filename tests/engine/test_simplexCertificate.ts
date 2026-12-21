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

  it("allows each product half a unit in its last place, and the terms the bounds moved, and no more", () => {
    assert.ok(satisfiesRow(row([0.3], "=", 3), [10]));
    assert.ok(!satisfiesRow(row([0.3], "=", 3.0000000000000009), [10]));
    assert.ok(satisfiesRow({ coefficients: [1], op: "<=", rhs: 0, shiftedSize: 10 }, [3.7e-16]));
    assert.ok(!satisfiesRow(row([1], "<=", 0), [3.7e-16]));
  });

  it("judges subnormal products exactly, where each rounds to the same value", () => {
    const smallest = Number.MIN_VALUE;
    assert.ok(!satisfiesRow(row([smallest, -smallest, 1], "<=", 0), [1.25, 1, 0]));
    assert.ok(satisfiesRow(row([smallest, -smallest, 1], "<=", 0), [1, 1, 0]));
  });

  it("judges a product of nonzero operands that overflows or underflows to 0 exactly", () => {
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
    assert.ok(!isCertifiedRay([row([1, -1], "=", 0), row([1, -(1 - 2 ** -52)], "<=", 0)], [0, 1], [1, 1]));
  });

  it("takes a gain whose terms nearly cancel by its exact sign", () => {
    assert.ok(isCertifiedRay([row([1, -1], "<=", 1)], [1e9, -999999999.999999], [1, 1]));
    assert.ok(!isCertifiedRay([row([1, -1], "<=", 1)], [1e9, -1e9], [1, 1]));
  });

  it("refuses a direction below 0, all zero, not finite, or whose terms underflow", () => {
    assert.ok(!isCertifiedRay([], [1, 1], [-1e-12, 1]));
    assert.ok(!isCertifiedRay([], [1, 1], [0, 0]));
    assert.ok(!isCertifiedRay([], [1, 1], [Number.NaN, 1]));
    assert.ok(!isCertifiedRay([], [1, 1], [Number.POSITIVE_INFINITY, 1]));
    assert.ok(!isCertifiedRay([row([1, -1e-30, 0], "=", 0), row([1e-300, 0, 1], "<=", 0)], [0, 1, 0], [1e-30, 1, 0]));
  });
});

type Op = LinearRow["op"];
const optimumAt = (objective: number[], rows: [number[], Op, number][], x: number[]): void => {
  const result = solveLinear({ objective, rows: rows.map(([coefficients, op, rhs]) => row(coefficients, op, rhs)) });
  assert.ok(result.kind === "optimal", JSON.stringify(result));
  assert.deepEqual(result.x, x);
};

describe("solveLinear where the second solve has no certificate", () => {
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
});

describe("solveLinear where a certificate is decided exactly", () => {
  it("keeps the only feasible point where a row misses by a share near a double's precision", () => {
    const rows: [number[], Op, number][] = [
      [[1, -1], "=", 0],
      [[1, -0.999999999999999], "<=", 0],
    ];
    optimumAt([0, 1e-12], rows, [0, 0]);
    optimumAt([0, 1e-12], [...rows, [[0, 1], "<=", 1e12]], [0, 0]);
    optimumAt(
      [0, 1e-12],
      [
        [[1, -1], "=", 0],
        [[1, -(1 - 2 ** -52)], "<=", 0],
        [[0, 1], "<=", 1e12],
      ],
      [0, 0],
    );
  });

  it("keeps a ray whose gain is below its rounding but exactly positive", () => {
    assert.deepEqual(solveLinear({ objective: [1e9, -999999999.999999], rows: [row([1, -1], "<=", 1)] }), { kind: "unbounded" });
  });

  it("keeps the point where subnormal products round alike, for a cap and without", () => {
    const rows: [number[], Op, number][] = [
      [[1, -1.25, 0], "=", 0],
      [[Number.MIN_VALUE, -Number.MIN_VALUE, 1], "<=", 0],
    ];
    optimumAt([0, 1e-12, 0], rows, [0, 0, 0]);
    optimumAt([0, 1e-12, 0], [...rows, [[0, 1, 0], "<=", 1]], [0, 0, 0]);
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
    [1000000.000000005, 1000000.000000002].forEach((looser) => {
      const result = solveLinear({ objective: [1e6, 0], rows: [row([1, 1e12], "<=", looser), row([1, 1e12], "<=", 1000000)] });
      assert.ok(result.kind === "optimal" && result.x[0] === 1e6, JSON.stringify(result));
      assert.deepEqual(
        result.prices?.rows.map((price) => price + 0),
        [0, 1e6],
      );
    });
  });

  it("keeps infeasible for equalities that contradict by a share below the tolerance", () => {
    const equal = (rhs: number): LinearRow => row([1, 0], "=", rhs);
    const rows = [row([0, 1e-12], "<=", 1), row([0, 1e-12], "=", 1e-12), equal(1e10), equal(10000000005), equal(10000000005), equal(10000000005)];
    assert.deepEqual(solveLinear({ objective: [0, 0], rows }), { kind: "infeasible" });
    const near = [row([0, 1e-12], "=", 1), equal(1e6), equal(1000000.000000002)];
    assert.deepEqual(solveLinear({ objective: [0, 0], rows: near }), { kind: "infeasible" });
  });
});
