import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Constraint, Point } from "../../src/engine/functions/active-set-math.ts";
import { solveQuadraticProgram, solveQuadraticProgramWithMultipliers, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { missesNoRowMore, refinedAtVertex } from "../../src/engine/functions/quadratic-vertex-refinement-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilled } from "./quadraticProgramChecks.ts";
import { answerFaults, rescaledAnswerFaults } from "./quadraticProgramVerdict.ts";

const FREE = { lower: -Infinity, upper: Infinity };
const OPTIMAL = (): boolean => true;
const IDENTITY = [
  [1, 0],
  [0, 1],
];
const pointAt = (x: number[]): Point => ({ x, drift: x.map(() => 0) });
const SUM_IS_TWO: Constraint = { normal: [1, 1], rhs: 2, equality: true };
const X_AT_MOST_Y: Constraint = { normal: [1, -1], rhs: 0, equality: false };
const X_AT_MOST_ONE: Constraint = { normal: [1], rhs: 1, equality: false };
const X_BOX: Constraint = { normal: [1, 0], rhs: 1, equality: false, bound: { variable: 0, value: 1 } };

describe("missesNoRowMore", () => {
  it("passes a point that misses no row more, and one that misses by the rounding of the row's terms", () => {
    assert.equal(missesNoRowMore([SUM_IS_TWO, X_AT_MOST_Y], [1.5, 1], [1, 1]), true);
    assert.equal(missesNoRowMore([X_AT_MOST_Y], [0, 1], [1, 1]), true);
    assert.equal(missesNoRowMore([SUM_IS_TWO], [1, 1], [1e16, -1e16 + 2]), true);
    assert.equal(missesNoRowMore([], [], []), true);
  });

  it("fails a point that misses an equality or an inequality more than before", () => {
    assert.equal(missesNoRowMore([SUM_IS_TWO], [1, 1], [1, 1.25]), false);
    assert.equal(missesNoRowMore([X_AT_MOST_Y], [0, 1], [1.5, 1]), false);
    assert.equal(missesNoRowMore([X_AT_MOST_Y], [Number.NaN, 1], [1.5, 1]), false);
  });
});

describe("refinedAtVertex", () => {
  it("puts a vertex back on its working rows, an inequality held as an equality", () => {
    const refined = refinedAtVertex([SUM_IS_TWO, X_AT_MOST_Y], [SUM_IS_TWO, X_AT_MOST_Y], [0, 1], [FREE, FREE], pointAt([1 - 1e-9, 1 + 1e-9]), OPTIMAL);
    assert.deepEqual(refined.x, [1, 1]);
  });

  it("leaves a point that is not a vertex, or whose working set holds only boxes, as it is", () => {
    const point = pointAt([1 + 1e-9, 1 - 1e-9]);
    assert.equal(refinedAtVertex([SUM_IS_TWO], [SUM_IS_TWO], [0], [FREE, FREE], point, OPTIMAL), point);
    assert.equal(refinedAtVertex([], [X_BOX, X_BOX], [0, 1], [FREE, FREE], point, OPTIMAL), point);
    const empty = pointAt([]);
    assert.equal(refinedAtVertex([], [], [], [], empty, OPTIMAL), empty);
  });

  it("skips a working index past the constraints, and keeps the point where the refinement misses a stated row", () => {
    const point = pointAt([1 + 1e-9, 1 - 1e-9]);
    const [x = NaN, y = NaN] = refinedAtVertex([SUM_IS_TWO], [SUM_IS_TWO], [0, 7], [FREE, FREE], point, OPTIMAL).x;
    assert.equal(x + y, 2);
    const stricter: Constraint = { normal: [1], rhs: 0.5, equality: false };
    const kept = pointAt([0.4]);
    assert.equal(refinedAtVertex([X_AT_MOST_ONE, stricter], [X_AT_MOST_ONE], [0], [FREE], kept, OPTIMAL), kept);
  });

  it("keeps the point where the refined one misses a stated row more", () => {
    const point = pointAt([1 - 1e-9, 1 + 1e-9]);
    const below: Constraint = { normal: [1, 0], rhs: 1 - 1e-12, equality: false };
    assert.equal(refinedAtVertex([SUM_IS_TWO, X_AT_MOST_Y, below], [SUM_IS_TWO, X_AT_MOST_Y], [0, 1], [FREE, FREE], point, OPTIMAL), point);
  });

  it("keeps the point where the refined one is no longer optimal", () => {
    const point = pointAt([1 - 1e-9, 1 + 1e-9]);
    assert.equal(
      refinedAtVertex([SUM_IS_TWO, X_AT_MOST_Y], [SUM_IS_TWO, X_AT_MOST_Y], [0, 1], [FREE, FREE], point, () => false),
      point,
    );
  });
});

// Seed 814020's trial 35 of the rescaled-program suite: a full-rank vertex whose last blocking move left its working rows
// a residual their large multipliers turned into an objective error past the exact verdict's allowance.
const SEED_814020_ORIGINAL: QuadraticProgramSpec = {
  q: [
    [58, 30, -7, -32, 7],
    [30, 35, -9, -17, -7],
    [-7, -9, 5, 0, 6],
    [-32, -17, 0, 34, -27],
    [7, -7, 6, -27, 42],
  ],
  c: [-1, 0, 0, 0, -3],
  inequalities: {
    coefficients: [
      [4, -4, 5, -5, 5],
      [5, -4, -3, 4, 0],
      [-4, 0, 3, 5, 3],
    ],
    rhs: [-11, -22, -7],
  },
  equalities: {
    coefficients: [
      [4, 0, 2, 1, 1],
      [3, 1, 1, 2, 4],
    ],
    rhs: [-8, -5],
  },
  bounds: [
    { lower: -2, upper: -1 },
    { lower: 2, upper: 3 },
    { lower: -1, upper: 1 },
    { lower: -3, upper: -1 },
    { lower: 0, upper: 1 },
  ],
};
const SEED_814020_SCALES = [1, 1, 1, 10, 0.1];
const SEED_814020_RESCALED: QuadraticProgramSpec = {
  q: [
    [58000000, 30000000, -7000000, -320000000, 700000],
    [30000000, 35000000, -9000000, -170000000, -700000],
    [-7000000, -9000000, 5000000, 0, 600000],
    [-320000000, -170000000, 0, 3400000000, -27000000],
    [700000, -700000, 600000, -27000000, 420000.00000000006],
  ],
  c: [-1000000, 0, 0, 0, -300000],
  inequalities: {
    coefficients: [
      [0.4, -0.4, 0.5, -5, 0.05000000000000001],
      [0.0000049999999999999996, -0.000004, -0.000003, 0.000039999999999999996, 0],
      [-0.4, 0, 0.30000000000000004, 5, 0.030000000000000006],
    ],
    rhs: [-1.1, -0.000022, -0.7000000000000001],
  },
  equalities: {
    coefficients: [
      [0.4, 0, 0.2, 1, 0.010000000000000002],
      [300000, 100000, 100000, 2000000, 40000],
    ],
    rhs: [-0.8, -500000],
  },
  bounds: [
    { lower: -2, upper: -1 },
    { lower: 2, upper: 3 },
    { lower: -1, upper: 1 },
    { lower: -0.3, upper: -0.1 },
    { lower: 0, upper: 10 },
  ],
};

describe("QUADPROG at a full-rank vertex", () => {
  it("answers a rescaled program at its exact optimum, not where the last blocking move's rounding left it", () => {
    const answer = solveQuadraticProgram(SEED_814020_RESCALED);
    if (isSpreadsheetErrorValue(answer)) assert.fail(answer.code);
    assert.deepEqual(rescaledAnswerFaults(SEED_814020_ORIGINAL, SEED_814020_RESCALED, answer.x, SEED_814020_SCALES).faults, []);
  });
});

// Exact optima the search reaches, where a refinement would miss a tighter row, be cut short by a box, or follow a
// negative multiplier within the search's tolerance.
const EXACT_OPTIMA: QuadraticProgramSpec[] = [
  {
    q: IDENTITY,
    c: [-1e10, -2],
    inequalities: {
      coefficients: [
        [1, 1],
        [1, 1],
      ],
      rhs: [10000000001, 1e10],
    },
    equalities: { coefficients: [[1, 0]], rhs: [1e10] },
    bounds: [FREE, FREE],
  },
  {
    q: [
      [0, 0],
      [0, 0],
    ],
    c: [1, 0],
    inequalities: { coefficients: [[1, 1]], rhs: [10000000001] },
    equalities: { coefficients: [[1, 0]], rhs: [1e10] },
    bounds: [FREE, { lower: -Infinity, upper: 0.5 }],
  },
  {
    q: IDENTITY,
    c: [-1e10, -1e10],
    inequalities: { coefficients: [[1, 0]], rhs: [10000000000.0002] },
    equalities: { coefficients: [[1, 1]], rhs: [2e10] },
    bounds: [FREE, FREE],
  },
];

describe("QUADPROG at a vertex where the refinement is not permitted", () => {
  it("does not force a working inequality the search counted as active within its allowance, but slack, onto its row", () => {
    assert.deepEqual(spilled("=QUADPROG({0,0;0,1E7},{0,0},{1,1},10000000.0015,{1,0},1E7,-1)"), [10000000, 0, 0]);
    assert.deepEqual(spilled("=QUADPROG({0,0;0,1E300},{0,0},{1,1},1000000000100000,{1,0},1E15,-1)"), [1e15, 0, 0]);
    assert.deepEqual(spilled("=QUADPROG({0,0;0,1},{0,0},{1,1;1,1},{10000000001;10000000000.25},{1,0},1E10)"), [1e10, 0, 0]);
  });

  it("fits SLSQP's subproblem multipliers where the refined answer is", () => {
    const answer = solveQuadraticProgramWithMultipliers({
      q: [
        [1, 0],
        [0, 1],
      ],
      c: [-1e10, -2],
      inequalities: { coefficients: [[1, 1]], rhs: [10000000001] },
      equalities: { coefficients: [[1, 0]], rhs: [1e10] },
      bounds: [FREE, FREE],
    });
    if (isSpreadsheetErrorValue(answer)) assert.fail(answer.code);
    const [x = NaN, y = NaN] = answer.x;
    const [inequality = NaN] = answer.inequalityMultipliers;
    const [equality = NaN] = answer.equalityMultipliers;
    assert.deepEqual([x, y, equality, inequality], [1e10, 1, -1, 1]);
  });

  it("keeps a point that is the exact optimum where the refinement would miss a stated row or leave it", () => {
    EXACT_OPTIMA.forEach((spec) => {
      const answer = solveQuadraticProgramWithMultipliers(spec);
      if (isSpreadsheetErrorValue(answer)) assert.fail(answer.code);
      assert.deepEqual(answerFaults(spec, answer.x), [], JSON.stringify(spec));
    });
  });

  it("keeps the point where the multipliers fitted at the refined one are not finite", () => {
    const a = 2 ** -1045;
    const spec: QuadraticProgramSpec = {
      q: IDENTITY,
      c: [-1e10 - 2, -2],
      inequalities: { coefficients: [[1, 1]], rhs: [1e10 + 2 ** -16] },
      equalities: { coefficients: [[a, 0]], rhs: [a * 1e10] },
      bounds: [FREE, FREE],
    };
    const answer = solveQuadraticProgramWithMultipliers(spec);
    if (isSpreadsheetErrorValue(answer)) assert.fail(answer.code);
    assert.ok([...answer.equalityMultipliers, ...answer.inequalityMultipliers].every(Number.isFinite));
    assert.deepEqual(solveQuadraticProgram(spec), { x: answer.x, fun: answer.fun });
  });

  it("keeps the point where the objective at the refined one is not finite", () => {
    const answer = solveQuadraticProgram({
      q: [
        [0, 0],
        [0, 0],
      ],
      c: [0, -1e300],
      inequalities: { coefficients: [[1, 1e-4]], rhs: [1e15 + 1e5] },
      equalities: { coefficients: [[1, 0]], rhs: [1e15] },
      bounds: [FREE, FREE],
    });
    assert.ok(!isSpreadsheetErrorValue(answer));
  });
});
