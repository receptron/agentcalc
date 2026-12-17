/**
 * The exact QUADPROG reference the generated properties judge answers by: the optimal value of hand programs whose
 * optimum is known, and the verdict on answers, accepting an optimum up to rounding and rejecting the wrong points the
 * allowance-based checkers let through (#138).
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { solveQuadraticProgram, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { Rational } from "./exactRational.ts";
import { constraintRows, exactObjective, exactOptimum, isExactlyInfeasible, subsetsUpTo } from "./quadraticProgramExact.ts";
import {
  answerFaults,
  checkAgainstExact,
  exactAnswerFaults,
  feasibilityFaults,
  mappedBack,
  rescaledAnswerFaults,
  rescaledFallback,
} from "./quadraticProgramVerdict.ts";

const none = { coefficients: [], rhs: [] };
const box = (lower: number, upper: number, n: number): QuadraticProgramSpec["bounds"] => Array.from({ length: n }, () => ({ lower, upper }));
const zero = (n: number): number[][] => Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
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

/** QUADPROG's answer to `solved`, each entry times its factor in `variableScales` (1 when none). */
function mappedAnswer(solved: QuadraticProgramSpec, variableScales: readonly number[] = []): number[] {
  const answer = solveQuadraticProgram(solved);
  assert.ok(!isSpreadsheetErrorValue(answer), "solved");
  return answer.x.map((value, j) => value * (variableScales[j] ?? 1));
}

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

describe("the rescaled programs whose correct answers the allowance-based checkers failed (#138)", () => {
  it("QUADPROG_SCALE_SEED=897814, trial 83: x₂ the rounding of 0 under a row scaled by 1e-10", () => {
    const original: QuadraticProgramSpec = {
      q: zero(2),
      c: [-4, -5],
      inequalities: {
        coefficients: [
          [0, 1],
          [-5, 1],
        ],
        rhs: [0, -5],
      },
      equalities: none,
      bounds: [
        { lower: 0, upper: 3 },
        { lower: -2, upper: 2 },
      ],
    };
    const scaled: QuadraticProgramSpec = {
      q: zero(2),
      c: [-0.0004, -0.000005000000000000001],
      inequalities: {
        coefficients: [
          [0, 1.0000000000000002e-10],
          [-0.000049999999999999996, 1e-7],
        ],
        rhs: [0, -0.0000049999999999999996],
      },
      equalities: none,
      bounds: [
        { lower: 0, upper: 0.3 },
        { lower: -20, upper: 20 },
      ],
    };
    assert.deepEqual(rescaledAnswerFaults(original, scaled, mappedAnswer(scaled), [10, 0.1]), { faults: [], fallback: "none" });
  });
});

describe("the rescaled program of QUADPROG_SCALE_SEED=259066 (#138)", () => {
  it("QUADPROG_SCALE_SEED=259066, trial 91: x₂ the rounding of 0 with a tiny equality weight", () => {
    const original: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 1],
      ],
      c: [2, 0],
      inequalities: none,
      equalities: { coefficients: [[5, 1]], rhs: [-5] },
      bounds: [
        { lower: -1, upper: 1 },
        { lower: -2, upper: 0 },
      ],
    };
    const scaled: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 10],
      ],
      c: [0.2, 0],
      inequalities: none,
      equalities: { coefficients: [[5e-7, 0.000001]], rhs: [-5e-7] },
      bounds: [
        { lower: -1, upper: 1 },
        { lower: -0.2, upper: 0 },
      ],
    };
    assert.deepEqual(rescaledAnswerFaults(original, scaled, mappedAnswer(scaled), [1, 10]), { faults: [], fallback: "none" });
  });
});

describe("a rescaled program judged at its own exact optimum (#138)", () => {
  const side = { lower: -1, upper: 1 };
  const original: QuadraticProgramSpec = {
    q: zero(5),
    c: [-1, 0, 0, 0, 0],
    inequalities: {
      coefficients: [
        [1, -2, 0, 0, 0],
        [0, 1, -2, 0, 0],
        [0, 0, 1, -4, 0],
      ],
      rhs: [0, 0, 0],
    },
    equalities: { coefficients: [[0, 0, 0, 1, -5]], rhs: [-5] },
    bounds: [side, side, side, side, { lower: 1, upper: 1 }],
  };
  const scales = [1, 1, 1, 10, 0.1];
  const scaled: QuadraticProgramSpec = {
    q: zero(5),
    c: [-1, 0, 0, 0, 0],
    inequalities: {
      coefficients: [
        [1, -2, 0, 0, 0],
        [0, 1, -2, 0, 0],
        [0, 0, 1, -40, 0],
      ],
      rhs: [0, 0, 0],
    },
    equalities: { coefficients: [[0, 0, 0, 0.1 * 10, 0.1 * 0.1 * -5]], rhs: [0.1 * -5] },
    bounds: [side, side, side, { lower: -0.1, upper: 0.1 }, { lower: 10, upper: 10 }],
  };

  it("accepts QUADPROG's answer where a chain of rows amplifies the rounded equality past the original's allowance", () => {
    const answer = mappedAnswer(scaled);
    assert.deepEqual(rescaledAnswerFaults(original, scaled, answer, scales), { faults: [], fallback: "none" });
    assert.notDeepEqual(
      answerFaults(
        original,
        answer.map((value, j) => value * (scales[j] ?? 1)),
      ),
      [],
    );
  });

  it("rejects an answer short of the rescaled program's optimum", () => {
    const short = mappedAnswer(scaled).map((value, j) => (j === 0 ? value - 2 ** -20 : value));
    const verdict = rescaledAnswerFaults(original, scaled, short, scales);
    assert.equal(verdict.fallback, "none");
    assert.notDeepEqual(verdict.faults, []);
  });
});

describe("a rescaled program whose rounded rows are exactly infeasible (#138)", () => {
  const original: QuadraticProgramSpec = {
    q: zero(1),
    c: [-5],
    inequalities: { coefficients: [[-5], [2], [4]], rhs: [5, -2, -2] },
    equalities: none,
    bounds: box(-1, 1, 1),
  };
  const scaled: QuadraticProgramSpec = {
    q: zero(1),
    c: [-0.5],
    inequalities: { coefficients: [[-50000000000], [2e-8], [400000]], rhs: [5000000000, -2e-9, -20000] },
    equalities: none,
    bounds: box(-0.1, 0.1, 1),
  };

  it("is proven infeasible though the original is not", () => {
    assert.equal(isExactlyInfeasible(scaled), true);
    assert.equal(isExactlyInfeasible(original), false);
  });

  it("falls back to the original's rows, accepting an answer that meets them", () => {
    assert.deepEqual(rescaledAnswerFaults(original, scaled, [-0.1], [10]), { faults: [], fallback: "infeasible" });
  });

  it("falls back to the original's rows, rejecting an answer that misses one", () => {
    const verdict = rescaledAnswerFaults(original, scaled, [-0.09], [10]);
    assert.equal(verdict.fallback, "infeasible");
    assert.notDeepEqual(verdict.faults, []);
  });

  it("falls back to the original's rows, not the infeasible program's", () => {
    const farApart: QuadraticProgramSpec = { ...scaled, inequalities: { coefficients: [[1], [-1]], rhs: [-0.2, 0.1] } };
    assert.deepEqual(rescaledAnswerFaults(original, farApart, [-0.1], [10]), { faults: [], fallback: "infeasible" });
  });
});

describe("a rescaled program whose rounded Q is indefinite (Codex round 6)", () => {
  const original: QuadraticProgramSpec = {
    q: [
      [1, 1],
      [1, 1],
    ],
    c: [0, 0],
    inequalities: none,
    equalities: none,
    bounds: box(-1, 1, 2),
  };
  const scaled: QuadraticProgramSpec = {
    q: [
      [0.01, 0.1],
      [0.1, 1],
    ],
    c: [0, 0],
    inequalities: none,
    equalities: none,
    bounds: [
      { lower: -1, upper: 1 },
      { lower: -0.1, upper: 0.1 },
    ],
  };

  it("is not convex, so its KKT point at 0 is not certified and the verdict falls back", () => {
    assert.equal(rescaledFallback(scaled), "indefinite");
    assert.equal(rescaledFallback(original), "none");
    assert.deepEqual(rescaledAnswerFaults(original, scaled, [0, 0], [1, 10]), { faults: [], fallback: "indefinite" });
  });

  it("falls back to the original's rows, rejecting an answer outside its box", () => {
    const verdict = rescaledAnswerFaults(original, scaled, [0, 0.2], [1, 10]);
    assert.equal(verdict.fallback, "indefinite");
    assert.notDeepEqual(verdict.faults, []);
  });
});

describe("a fallback judged at the exactly mapped-back answer (Codex round 7)", () => {
  const original: QuadraticProgramSpec = {
    q: zero(3),
    c: [0, 0, 0],
    inequalities: { coefficients: [[1, 0, 0]], rhs: [1] },
    equalities: { coefficients: [[0, 0, 1]], rhs: [1] },
    bounds: [
      { lower: 0, upper: 2 },
      { lower: 2, upper: 2 },
      { lower: 1, upper: 1 },
    ],
  };
  const scaled: QuadraticProgramSpec = {
    q: zero(3),
    c: [0, 0, 0],
    inequalities: { coefficients: [[10, 0, 0]], rhs: [1] },
    equalities: { coefficients: [[0, 0, 10]], rhs: [1] },
    bounds: [
      { lower: 0, upper: 0.2 },
      { lower: 2, upper: 2 },
      { lower: 0.1, upper: 0.1 },
    ],
  };

  it("accepts an answer whose exact image misses a row by its rounding", () => {
    assert.deepEqual(rescaledAnswerFaults(original, scaled, [0.1, 2, 0.1], [10, 1, 10]), { faults: [], fallback: "infeasible" });
  });

  it("rejects an answer whose image rounds onto the row but whose exact image misses it past the allowance", () => {
    const verdict = rescaledAnswerFaults(original, scaled, [7205759403792999 * 2 ** -56, 2, 0.1], [10, 1, 10]);
    assert.equal(verdict.fallback, "infeasible");
    assert.notDeepEqual(verdict.faults, []);
  });
});

describe("a rescaled program whose rounding moves a degenerate vertex (QUADPROG_SCALE_SEED=284320, trial 158)", () => {
  const original: QuadraticProgramSpec = {
    q: [
      [16, -20, -16, 0],
      [-20, 29, 10, -8],
      [-16, 10, 41, 20],
      [0, -8, 20, 16],
    ],
    c: [-3, -4, 5, 3],
    inequalities: {
      coefficients: [
        [5, 1, 1, -5],
        [4, -4, -5, 0],
        [0, 1, 3, -1],
        [-3, 1, -2, 4],
      ],
      rhs: [-6, 10, -3, 4],
    },
    equalities: { coefficients: [[-3, 0, 1, 3]], rhs: [3] },
    bounds: [
      { lower: 0, upper: 3 },
      { lower: -1, upper: -1 },
      { lower: -2, upper: 0 },
      { lower: 0, upper: 4 },
    ],
  };
  const scaled: QuadraticProgramSpec = {
    q: [
      [1.6e-6, -2e-7, -1.6e-6, 0],
      [-2e-7, 2.9e-8, 1e-7, -8e-7],
      [-1.6e-6, 1e-7, 4.1e-6, 1.9999999999999998e-5],
      [0, -8e-7, 1.9999999999999998e-5, 0.00015999999999999999],
    ],
    c: [-3e-7, -4e-8, 5e-7, 3e-6],
    inequalities: {
      coefficients: [
        [500000000, 10000000, 100000000, -5000000000],
        [4e-6, -4e-7, -4.9999999999999996e-6, 0],
        [0, 1.0000000000000002e-10, 3.0000000000000004e-9, -1e-8],
        [-3e-6, 1e-7, -2e-6, 3.9999999999999996e-5],
      ],
      rhs: [-600000000, 9.999999999999999e-6, -3.0000000000000004e-9, 4e-6],
    },
    equalities: { coefficients: [[-3e-12, 0, 1e-12, 3e-11]], rhs: [3e-12] },
    bounds: [
      { lower: 0, upper: 3 },
      { lower: -10, upper: -10 },
      { lower: -2, upper: 0 },
      { lower: 0, upper: 0.4 },
    ],
  };
  const scales = [1, 0.1, 1, 10];

  it("accepts QUADPROG's answer, the original's optimum, though the rounded program's own optimum is elsewhere", () => {
    const answer = mappedAnswer(scaled);
    assert.notDeepEqual(answerFaults(scaled, answer), []);
    assert.deepEqual(exactAnswerFaults(original, mappedBack(answer, scales)), []);
    assert.deepEqual(rescaledAnswerFaults(original, scaled, answer, scales), { faults: [], fallback: "none" });
  });

  it("rejects an answer that neither program's verdict accepts", () => {
    const off = mappedAnswer(scaled).map((value, j) => (j === 3 ? value + 2 ** -20 : value));
    const verdict = rescaledAnswerFaults(original, scaled, off, scales);
    assert.equal(verdict.fallback, "none");
    assert.notDeepEqual(verdict.faults, []);
  });
});
