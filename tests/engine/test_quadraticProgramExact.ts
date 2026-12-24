/**
 * The exact QUADPROG reference the generated properties judge answers by: the optimal value of hand programs whose
 * optimum is known, and the verdict on answers, accepting an optimum up to rounding and rejecting the wrong points the
 * allowance-based checkers let through (#138).
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import type { Rational } from "./exactRational.ts";
import { box, mappedAnswer, none, zero } from "./quadraticProgramFixtures.ts";
import { constraintRows, exactObjective, exactOptimum, subsetsUpTo } from "./quadraticProgramExact.ts";
import { answerFaults, checkAgainstExact, feasibilityFaults } from "./quadraticProgramVerdict.ts";

const fraction = (numerator: bigint, denominator = 1n): Rational => ({ numerator, denominator });

/** The program's exact optimal value; fails when no active set certifies one. */
function optimalValue(problem: QuadraticProgramSpec, nearlyActive: number[] = []): Rational {
  const optimum = exactOptimum(problem, nearlyActive);
  assert.ok(optimum !== null, "an optimum is certified");
  return exactObjective(problem, optimum);
}

describe("the exact reference finds a program's optimal value", () => {
  const vertex: QuadraticProgramSpec = {
    q: [
      [2, 0],
      [0, 2],
    ],
    c: [-2, -4],
    inequalities: none,
    equalities: none,
    bounds: box(0, 1, 2),
  };

  it("at a vertex of the box, past the unconstrained minimum", () => {
    assert.deepEqual(optimalValue(vertex), fraction(-4n));
  });

  it("whatever rows it is told to try first", () => {
    assert.deepEqual(optimalValue(vertex, [1, 3]), fraction(-4n));
  });
});

describe("the exact reference finds the optimal value of a flat or degenerate program", () => {
  it("along an optimal edge of a linear program", () => {
    const edge: QuadraticProgramSpec = { q: zero(2), c: [-1, -1], inequalities: { coefficients: [[1, 1]], rhs: [1] }, equalities: none, bounds: box(0, 1, 2) };
    assert.deepEqual(optimalValue(edge), fraction(-1n));
  });

  it("along a flat direction of a semidefinite Q", () => {
    const flat: QuadraticProgramSpec = {
      q: [
        [1, 1],
        [1, 1],
      ],
      c: [-2, -2],
      inequalities: none,
      equalities: none,
      bounds: box(-5, 5, 2),
    };
    assert.deepEqual(optimalValue(flat), fraction(-2n));
  });

  it("at a degenerate vertex, where three rows meet in the plane", () => {
    const degenerate: QuadraticProgramSpec = {
      q: zero(2),
      c: [-1, -1],
      inequalities: {
        coefficients: [
          [1, 0],
          [0, 1],
          [1, 1],
        ],
        rhs: [1, 1, 2],
      },
      equalities: none,
      bounds: box(0, 3, 2),
    };
    assert.deepEqual(optimalValue(degenerate), fraction(-2n));
  });
});

describe("the exact reference finds the optimal value past dependent rows, as a fraction, or none", () => {
  it("with repeated and empty equalities", () => {
    const repeated: QuadraticProgramSpec = {
      q: [
        [1, 0],
        [0, 1],
      ],
      c: [0, 0],
      inequalities: none,
      equalities: {
        coefficients: [
          [1, 1],
          [1, 1],
          [0, 0],
        ],
        rhs: [2, 2, 0],
      },
      bounds: box(-5, 5, 2),
    };
    assert.deepEqual(optimalValue(repeated), fraction(1n));
  });

  it("as an exact fraction", () => {
    const third: QuadraticProgramSpec = { q: [[3]], c: [-1], inequalities: none, equalities: none, bounds: box(-1, 1, 1) };
    assert.deepEqual(optimalValue(third), fraction(-1n, 6n));
  });

  it("finds none for an infeasible program", () => {
    const infeasible: QuadraticProgramSpec = { q: [[1]], c: [0], inequalities: { coefficients: [[1]], rhs: [-1] }, equalities: none, bounds: box(0, 1, 1) };
    assert.equal(exactOptimum(infeasible), null);
    assert.deepEqual(answerFaults(infeasible, [0]), ["no active set certifies an optimum"]);
  });
});

describe("the exact reference's parts", () => {
  it("draw every subset up to a size once, smaller first", () => {
    assert.deepEqual(subsetsUpTo([1, 2, 3], 2), [[], [1], [2], [3], [1, 2], [1, 3], [2, 3]]);
    assert.deepEqual(subsetsUpTo([1, 2], 0), [[]]);
    assert.deepEqual(subsetsUpTo([], 3), [[]]);
  });

  it("read each finite box side as a row and skip an infinite one", () => {
    const rows = constraintRows({
      q: zero(2),
      c: [0, 0],
      inequalities: none,
      equalities: none,
      bounds: [
        { lower: 2, upper: 2 },
        { lower: -Infinity, upper: Infinity },
      ],
    });
    assert.deepEqual(rows, [
      { normal: [1, 0], rhs: 2, isEquality: false },
      { normal: [-1, 0], rhs: -2, isEquality: false },
    ]);
  });
});

describe("the verdict on an answer", () => {
  it("accepts the optimum, and an entry at the rounding of 0 beside a larger one", () => {
    const vertex: QuadraticProgramSpec = {
      q: zero(2),
      c: [-1, 0],
      inequalities: { coefficients: [[0, 5]], rhs: [0] },
      equalities: none,
      bounds: box(-3, 3, 2),
    };
    assert.deepEqual(answerFaults(vertex, [3, 0]), []);
    assert.deepEqual(answerFaults(vertex, [3, 2 ** -55]), []);
  });

  it("holds a row to the rounding of the whole answer, no more", () => {
    const rows = constraintRows({
      q: zero(2),
      c: [0, 0],
      inequalities: { coefficients: [[1, 1]], rhs: [2] },
      equalities: { coefficients: [[1, -1]], rhs: [0] },
      bounds: [],
    });
    assert.deepEqual(feasibilityFaults(rows, [1, 1]), []);
    assert.deepEqual(feasibilityFaults(rows.slice(0, 1), [1, 1 + 2 ** -47]), []);
    assert.equal(feasibilityFaults(rows.slice(0, 1), [1, 1 + 2 ** -43]).length, 1);
    assert.equal(feasibilityFaults(rows.slice(1), [1, 1 + 2 ** -43]).length, 1);
    assert.equal(feasibilityFaults(rows.slice(1), [1 + 2 ** -43, 1]).length, 1);
  });
});

describe("the verdict holds Q·x and the objective to the answer's rounding", () => {
  it("holds the objective to what the answer's rounding moves it, no more", () => {
    const vertex: QuadraticProgramSpec = { q: [[0]], c: [-2], inequalities: none, equalities: none, bounds: box(0, 1, 1) };
    assert.deepEqual(answerFaults(vertex, [1 - 2 ** -50]), []);
    assert.deepEqual(answerFaults(vertex, [1 - 2 ** -40]).length, 1);
  });

  it("holds Q·x to the optimum's, so a curved direction off the optimum fails though f moves only to second order", () => {
    const vertex: QuadraticProgramSpec = {
      q: [
        [2, 0],
        [0, 2],
      ],
      c: [-2, -4],
      inequalities: none,
      equalities: none,
      bounds: box(0, 1, 2),
    };
    assert.deepEqual(answerFaults(vertex, [1 - 2 ** -50, 1]), []);
    assert.deepEqual(answerFaults(vertex, [1 - 2 ** -24, 1]).length, 1);
  });

  it("holds rows, Q·x and the objective to allowances computed exactly, met to the last fraction and missed by one", () => {
    const u = 2 ** -98;
    const entryError = (largest: number): number => 2 ** -46 * largest;
    const exactlyMet = (largest: number): number[] => [entryError(largest), entryError(largest), largest];
    const justMissed = (largest: number): number[] => [entryError(largest), entryError(largest) + u, largest];
    const linear: QuadraticProgramSpec = {
      q: zero(3),
      c: [2, 1, 0],
      inequalities: { coefficients: [[2, 1, 0]], rhs: [0] },
      equalities: none,
      bounds: box(0, 2, 3),
    };
    assert.deepEqual(answerFaults(linear, exactlyMet(1 + 3 * 2 ** -52)), []);
    assert.equal(answerFaults(linear, justMissed(1 + 2 ** -52)).length, 2);
    const curved: QuadraticProgramSpec = {
      q: [
        [4, 2, 0],
        [2, 1, 0],
        [0, 0, 0],
      ],
      c: [0, 0, 0],
      inequalities: none,
      equalities: none,
      bounds: box(0, 2, 3),
    };
    assert.deepEqual(answerFaults(curved, exactlyMet(1 + 3 * 2 ** -52)), []);
    assert.equal(answerFaults(curved, justMissed(1 + 2 ** -52)).length, 2);
  });
});

describe("the verdict on optimal sets and box sides", () => {
  it("accepts any point of an optimal set along Q's null space", () => {
    const flat: QuadraticProgramSpec = {
      q: [
        [1, 1],
        [1, 1],
      ],
      c: [-2, -2],
      inequalities: none,
      equalities: none,
      bounds: box(-5, 5, 2),
    };
    assert.deepEqual(answerFaults(flat, [0, 2]), []);
    assert.deepEqual(answerFaults(flat, [3, -1]), []);
    assert.deepEqual(answerFaults(flat, [3, -1 + 2 ** -20]).length, 3);
  });

  it("accepts a point past a side within rounding where the curvature alone moves the objective", () => {
    const side = 2 ** 40;
    const past = side + 2 ** -8;
    const pulled: QuadraticProgramSpec = { q: [[1]], c: [-past], inequalities: none, equalities: none, bounds: box(0, side, 1) };
    assert.deepEqual(answerFaults(pulled, [past]), []);
    assert.equal(answerFaults(pulled, [side + 2 ** -4]).length, 3);
  });

  it("rejects a point off a box side", () => {
    const vertex: QuadraticProgramSpec = { q: [[1]], c: [-2], inequalities: none, equalities: none, bounds: box(0, 1, 1) };
    assert.deepEqual(answerFaults(vertex, [1]), []);
    assert.equal(feasibilityFaults(constraintRows(vertex), [1 + 2 ** -40]).length, 1);
    assert.equal(feasibilityFaults(constraintRows(vertex), [-(2 ** -40)]).length, 1);
  });
});

describe("the verdict on points the allowance-based checkers accepted wrongly (#138)", () => {
  it("rejects a point a tight redundant row would link to a fixed large variable (#138 round 30)", () => {
    const d = 2 ** -22;
    const large = 2 ** 24;
    const roundThirty = (firstRhs: number): QuadraticProgramSpec => ({
      q: zero(3),
      c: [0, -1, 0],
      inequalities: {
        coefficients: [
          [1, 1 + d, 0],
          [1, 1, 1],
        ],
        rhs: [firstRhs, large + 2],
      },
      equalities: { coefficients: [[1, 1, 0]], rhs: [2] },
      bounds: [
        { lower: 0, upper: Infinity },
        { lower: 0, upper: Infinity },
        { lower: large, upper: large },
      ],
    });
    assert.deepEqual(answerFaults(roundThirty(2 + 2 * d), [0, 2, large]), []);
    assert.notDeepEqual(answerFaults(roundThirty(2 + 2 * d), [1, 1, large]), []);
    assert.notDeepEqual(answerFaults(roundThirty(2), [1, 1, large]), []);
  });

  it("rejects a point a fixed variable's large coefficient would excuse (#138 round 31)", () => {
    const m = 4194304;
    const roundThirtyOne = (rhs: number): QuadraticProgramSpec => ({
      q: zero(3),
      c: [-1, 0, 0],
      inequalities: { coefficients: [[1, 0, m]], rhs: [rhs] },
      equalities: { coefficients: [[1, 1, 0]], rhs: [m] },
      bounds: [
        { lower: -Infinity, upper: Infinity },
        { lower: -Infinity, upper: Infinity },
        { lower: 0, upper: 0 },
      ],
    });
    assert.deepEqual(answerFaults(roundThirtyOne(0.125), [0.125, m - 0.125, 0]), []);
    assert.notDeepEqual(answerFaults(roundThirtyOne(0.125), [0, m, 0]), []);
    assert.notDeepEqual(answerFaults(roundThirtyOne(-0.125), [0, m, 0]), []);
  });
});

describe("the verdict on a descent hidden by cancelling gradient terms (#203)", () => {
  it("rejects a descent along Q's null space whose gradient is large terms cancelling exactly (#203 round 10)", () => {
    const large = 2 ** 46;
    const cancelling: QuadraticProgramSpec = {
      q: [
        [large, large, 0],
        [large, large, 0],
        [0, 0, 0],
      ],
      c: [-1, 1, 0],
      inequalities: { coefficients: [[1, 0, 1]], rhs: [1] },
      equalities: none,
      bounds: box(-2, 2, 3),
    };
    assert.notDeepEqual(answerFaults(cancelling, [1, -1, 0]), []);
    const beside: QuadraticProgramSpec = {
      q: [
        [large, large, 0, 0],
        [large, large, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ],
      c: [-1, -2, -1, 2 ** 48],
      inequalities: { coefficients: [[1, 0, 1, 0]], rhs: [1] },
      equalities: none,
      bounds: [...box(-2, 2, 3), { lower: 0, upper: 1 }],
    };
    assert.notDeepEqual(answerFaults(beside, [1, -1, 0, 0]), []);
  });
});

describe("the generated programs whose correct answers the allowance-based checkers failed (#138)", () => {
  it("QUADPROG_SEED=362896, trial 108: x₂ the rounding of 0 under the row 5·x₂ ≤ 0", () => {
    const problem: QuadraticProgramSpec = {
      q: zero(2),
      c: [1, 0],
      inequalities: {
        coefficients: [
          [0, 5],
          [1, 5],
          [0, -2],
        ],
        rhs: [0, -1, 1],
      },
      equalities: none,
      bounds: [
        { lower: -3, upper: 0 },
        { lower: -2, upper: 2 },
      ],
    };
    checkAgainstExact(problem, mappedAnswer(problem), "QUADPROG's answer");
  });

  it("QUADPROG_SEED=721786, trial 40: x₃ the rounding of 0 in the equality 4·x₁ + 4·x₃ = 0", () => {
    const problem: QuadraticProgramSpec = {
      q: zero(4),
      c: [-5, 5, 2, -5],
      inequalities: {
        coefficients: [
          [3, -2, 2, -3],
          [-5, -1, -3, -3],
        ],
        rhs: [-3, -2],
      },
      equalities: { coefficients: [[4, 0, 4, 0]], rhs: [0] },
      bounds: [
        { lower: -1, upper: 0 },
        { lower: 0, upper: 4 },
        { lower: -1, upper: 1 },
        { lower: -2, upper: 2 },
      ],
    };
    checkAgainstExact(problem, mappedAnswer(problem), "QUADPROG's answer");
  });
});

describe("the verdict at an optimum of 0, where Q·x is balanced against c (#588)", () => {
  it("holds Q·x at an optimum of 0 to the rounding of c, in an entry whose own c is 0 too, and no more", () => {
    const line: QuadraticProgramSpec = {
      q: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      c: [1, -1, 0],
      inequalities: none,
      equalities: { coefficients: [[1, -1, 0]], rhs: [0] },
      bounds: box(-1, 1, 3),
    };
    const curvatureFaultsAt = (x: number[]): string[] => answerFaults(line, x).filter((fault) => fault.startsWith("(Q·x)"));
    assert.deepEqual(answerFaults(line, [2 ** -46, 2 ** -46, 0]), []);
    assert.deepEqual(answerFaults(line, [0, 0, 2 ** -46]), []);
    assert.equal(curvatureFaultsAt([2 ** -45, 2 ** -45, 0]).length, 2);
    assert.equal(curvatureFaultsAt([0, 0, 2 ** -45]).length, 1);
    assert.equal(curvatureFaultsAt([2 ** -30, 2 ** -30, 2 ** -30]).length, 3);
  });
});

describe("the generated programs whose answers a rounded step left beside an optimum of 0 (#588)", () => {
  it("QUADPROG_SEED=765840: x₁ and x₂ a rounded step from the optimum 0 along the equality 5·x₁ − 5·x₂ + 3·x₃ = 0", () => {
    const problem: QuadraticProgramSpec = {
      q: [
        [21, 32, -5],
        [32, 54, -11],
        [-5, -11, 10],
      ],
      c: [3, -3, 1],
      inequalities: none,
      equalities: { coefficients: [[5, -5, 3]], rhs: [0] },
      bounds: [
        { lower: -2, upper: 1 },
        { lower: -2, upper: 1 },
        { lower: -1, upper: 0 },
      ],
    };
    checkAgainstExact(problem, mappedAnswer(problem), "QUADPROG's answer");
  });

  it("QUADPROG_SEED=1125: x₁ and x₃ a rounded step from the optimum 0, in entries whose own c is 0", () => {
    const problem: QuadraticProgramSpec = {
      q: [
        [58, -27, -20],
        [-27, 37, 6],
        [-20, 6, 37],
      ],
      c: [0, 2, 0],
      inequalities: {
        coefficients: [
          [5, 5, -4],
          [2, -4, -2],
        ],
        rhs: [0, 1],
      },
      equalities: { coefficients: [[-5, -5, 5]], rhs: [0] },
      bounds: [
        { lower: -1, upper: 1 },
        { lower: 0, upper: 0 },
        { lower: -2, upper: 2 },
      ],
    };
    checkAgainstExact(problem, mappedAnswer(problem), "QUADPROG's answer");
  });
});
