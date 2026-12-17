/**
 * The verdict on QUADPROG's answers to rescaled programs (#138): the rescaled program's own exact verdict or the
 * original's at the exactly mapped-back answer, and the fallbacks when the rounded program is infeasible or not convex.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isExactlyInfeasible } from "./quadraticProgramExact.ts";
import { box, mappedAnswer, none, zero } from "./quadraticProgramFixtures.ts";
import { answerFaults, exactAnswerFaults, mappedBack, rescaledAnswerFaults, rescaledFallback } from "./quadraticProgramVerdict.ts";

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

/** QUADPROG_SCALE_SEED=284320, trial 158: the original program and its rescaled, rounded copy. */
const vertexOriginal: QuadraticProgramSpec = {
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
const vertexScaled: QuadraticProgramSpec = {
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
const vertexScales = [1, 0.1, 1, 10];

describe("a rescaled program whose rounding moves a degenerate vertex (QUADPROG_SCALE_SEED=284320, trial 158)", () => {
  it("accepts QUADPROG's answer, the original's optimum, though the rounded program's own optimum is elsewhere", () => {
    const answer = mappedAnswer(vertexScaled);
    assert.notDeepEqual(answerFaults(vertexScaled, answer), []);
    assert.deepEqual(exactAnswerFaults(vertexOriginal, mappedBack(answer, vertexScales)), []);
    assert.deepEqual(rescaledAnswerFaults(vertexOriginal, vertexScaled, answer, vertexScales), { faults: [], fallback: "none" });
  });

  it("rejects an answer that neither program's verdict accepts", () => {
    const off = mappedAnswer(vertexScaled).map((value, j) => (j === 3 ? value + 2 ** -20 : value));
    const verdict = rescaledAnswerFaults(vertexOriginal, vertexScaled, off, vertexScales);
    assert.equal(verdict.fallback, "none");
    assert.notDeepEqual(verdict.faults, []);
  });
});

/** QUADPROG_SCALE_SEED=214008, trial 130: rescaling leaves the KKT system ill-conditioned (condition number near 1e8). */
const conditionedOriginal: QuadraticProgramSpec = {
  q: [
    [50, -27, 2, 9, 11],
    [-27, 55, -9, 20, -15],
    [2, -9, 55, 47, -60],
    [9, 20, 47, 76, -66],
    [11, -15, -60, -66, 80],
  ],
  c: [2, -1, 2, 5, -2],
  inequalities: { coefficients: [[1, 0, 0, -5, -2]], rhs: [5] },
  equalities: { coefficients: [[-2, -2, 4, 0, 2]], rhs: [22] },
  bounds: [
    { lower: -2, upper: 1 },
    { lower: -4, upper: 0 },
    { lower: 3, upper: 4 },
    { lower: -2, upper: -1 },
    { lower: 0, upper: 3 },
  ],
};
const conditionedScaled: QuadraticProgramSpec = {
  q: [
    [0.0005000000000000001, -0.0027, 0.002, 9.000000000000002e-5, 0.011],
    [-0.0027, 0.055, -0.09, 0.002, -0.15],
    [0.002, -0.09, 5.5, 0.047, -6],
    [9.000000000000002e-5, 0.002, 0.047, 0.0007600000000000002, -0.066],
    [0.011, -0.15, -6, -0.066, 8],
  ],
  c: [0.0002, -0.001, 0.02, 0.0005, -0.02],
  inequalities: { coefficients: [[0.0001, 0, 0, -0.0005, -0.02]], rhs: [0.005] },
  equalities: { coefficients: [[-200, -2000, 40000, 0, 20000]], rhs: [22000] },
  bounds: [
    { lower: -20, upper: 10 },
    { lower: -4, upper: 0 },
    { lower: 0.3, upper: 0.4 },
    { lower: -20, upper: -10 },
    { lower: 0, upper: 0.3 },
  ],
};
const conditionedScales = [0.1, 1, 10, 0.1, 10];

describe("a rescaled program too ill-conditioned for Q·x (QUADPROG_SCALE_SEED=214008, trial 130)", () => {
  it("accepts QUADPROG's answer on rows and objective, though its forward error fails Q·x in both programs", () => {
    const answer = mappedAnswer(conditionedScaled);
    assert.ok(answerFaults(conditionedScaled, answer).some((fault) => fault.startsWith("(Q·x)")));
    assert.ok(exactAnswerFaults(conditionedOriginal, mappedBack(answer, conditionedScales)).some((fault) => fault.startsWith("(Q·x)")));
    assert.deepEqual(rescaledAnswerFaults(conditionedOriginal, conditionedScaled, answer, conditionedScales), { faults: [], fallback: "none" });
  });

  it("still rejects an answer whose objective misses", () => {
    const off = mappedAnswer(conditionedScaled).map((value, j) => (j === 0 ? value + 2 ** -10 : value));
    const verdict = rescaledAnswerFaults(conditionedOriginal, conditionedScaled, off, conditionedScales);
    assert.equal(verdict.fallback, "none");
    assert.notDeepEqual(verdict.faults, []);
  });
});
