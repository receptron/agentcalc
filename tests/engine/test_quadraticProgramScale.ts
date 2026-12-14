/**
 * QUADPROG where the program's own numbers are far from 1: each rounding test must be measured against the terms it
 * compares, never against one scale for the whole program.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activeSetSearch } from "../../src/engine/functions/active-set-math.ts";
import { solveQuadraticProgram, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { assertClose, checkFeasible, checkStationary, CLOSE_SHARE, SLACK, spilled } from "./quadraticProgramChecks.ts";
import { generatedProblem } from "./quadraticProgramGenerator.ts";
import { forTrials, type Random } from "./seededRandom.ts";

describe("QUADPROG with rows and gradients of very different sizes", () => {
  it("follow a small pull along a row whose other coefficient is huge", () => {
    assert.deepEqual(spilled("=QUADPROG({1,0;0,1},{0,-2},{1E11,1},1)"), [0, 1, -1.5]);
    assert.deepEqual(spilled("=QUADPROG({0,0;0,0},{0,-1},{1E11,1},1)"), [0, 1, -1]);
  });

  it("see a small pull beside a huge one as unbounded", () => {
    assert.deepEqual(spilled("=QUADPROG({0,0;0,0},{1E11,-1})"), [NUM_ERROR.code]);
  });

  it("follow a flat direction beside a steep curvature to its box", () => {
    assert.deepEqual(spilled("=QUADPROG({1E6,0;0,0},{0,-1},,,,,{0,1;100000,200000})"), [0, 200000, -200000]);
  });
});

describe("QUADPROG's feasibility in each row's own terms", () => {
  it("find a row missed by a share of a huge bound infeasible", () => {
    assert.deepEqual(spilled("=QUADPROG(1,0,,,{1;1},{0;1},{0,1E10})"), [NA_ERROR.code]);
  });

  it("meet an equality of tiny coefficients", () => {
    assertClose("=QUADPROG(1,0,,,1E-10,1E-8)", [100, 5000]);
  });
});

describe("QUADPROG at the ends of the number range", () => {
  it("reach the optimum from a lower bound of −1E17", () => {
    assert.deepEqual(spilled("=QUADPROG(1,-1,,,,,-1E17)"), [1, -0.5]);
  });

  it("step on when a long move leaves x short of stationary", () => {
    const problem = { q: [[1]], scale: 1, c: [-1], constraints: [] };
    const found = activeSetSearch(problem, { x: [-1e17], drift: [0] });
    assert.ok(found !== "unbounded" && !isSpreadsheetErrorValue(found) && found.x[0] === 1, JSON.stringify(found));
  });

  it("keep the objective finite where x·Q·x and c·x alone would overflow", () => {
    assert.deepEqual(spilled("=QUADPROG(1,-1.4E154)"), [1.4e154, -9.8e307]);
  });

  it("sum an objective whose terms overflow but cancel", () => {
    assert.deepEqual(spilled("=QUADPROG({0,0;0,0},{1E308,-1E308},,,,,{2,2})"), [2, 2, 0]);
  });

  it("read a row and a bound at the largest number", () => {
    assert.deepEqual(spilled("=QUADPROG(1,0,,,1.7976931348623157E308,1.7976931348623157E308)"), [1, 0.5]);
  });

  it("stop at a row whose products overflow or underflow", () => {
    assert.deepEqual(spilled("=QUADPROG(1,-1E110,1E200,1E200)"), [0.9999999999999999, -9.999999999999999e109]);
    assert.deepEqual(spilled("=QUADPROG(0,-1E-200,1E-200,1E-200)"), [1, -1e-200]);
  });
});

describe("QUADPROG where rounding meets degeneracy", () => {
  it("see a semidefinite Q's flat eigenvector as level when only its rounding pulls", () => {
    const answer = spilled('=QUADPROG({2,1,1;1,1,1;1,1,1},{-1,0,0},,,,,{"-inf","inf"})');
    const objective = answer.at(-1);
    assert.ok(typeof objective === "number" && Math.abs(objective + 0.5) <= 1e-12, JSON.stringify(answer));
  });

  it("keep a variable a long move did not touch off its far bound", () => {
    assertClose('=QUADPROG({0,0;0,1},{0,0},,,{1,0},1E12,{"-inf","inf";-5,5})', [1e12, 0, 0]);
    assertClose('=QUADPROG({0,0;0,1},{0,0},,,{1,0},1E17,{"-inf","inf";-5,5})', [1e17, 0, 0]);
    assertClose('=QUADPROG({0,0;0,1},{0,0},,,{1,1E-15},1E15,{"-inf","inf";-5,5})', [1e15, 0, 0]);
  });

  it("hold a row independent where a working normal has no entry", () => {
    assert.deepEqual(spilled("=QUADPROG({0,0;0,0},{0,-1},{1E15,1},1,{1,0},0,{0,10})"), [0, 1, -1]);
    assert.deepEqual(spilled("=QUADPROG({0,0;0,0},{0,-1},{1E15,1},1)"), [0, 1, -1]);
  });

  it("see a small pull along a flat direction past what the working normals' projection rounds", () => {
    assert.deepEqual(spilled('=QUADPROG({1,0,0;0,0,0;0,0,0},{-1,0,-1E-12},,,{1,1,1},0,{"-inf","inf"})'), [NUM_ERROR.code]);
    assertClose('=QUADPROG({1,0,0;0,0,0;0,0,0},{-1,0,-1E-12},,,{1,1,1},0,{"-inf","inf";"-inf","inf";"-inf",1E12})', [1, -1000000000001, 1e12, -1.5]);
  });

  it("keep a null-space direction's entry far smaller than the rest", () => {
    assertClose('=QUADPROG({1,0;0,1},{-1,0},,,{1,1E17},0,{"-inf","inf"})', [1, -1e-17, -0.5]);
    assertClose('=QUADPROG({0,0;0,0},{-1,0},,,{1,1E17},0,{-1,"inf"})', [1e17, -1, -1e17]);
  });

  it("meet equalities of very different sizes after phase 1", () => {
    assertClose("=QUADPROG({0,0;0,0},{0,0},,,{1,0;0,1},{1E8;0.1})", [1e8, 0.1, 0]);
    assertClose("=QUADPROG({1,0;0,1},{0,0},,,{1,0;0,1},{1;1E-17})", [1, 1e-17, 0.5]);
  });

  it("meet a redundant equality after the correction's refinement", () => {
    assertClose("=QUADPROG({0,0;0,0},{0,1},,,{1,0;2,5;0,1},{100000000;200000005;1})", [1e8, 1, 1]);
  });

  it("see a flat eigenvector's rounding beside a far larger curved eigenvalue as level", () => {
    const answer = spilled('=QUADPROG({500,500,500;500,501,501;500,501,501},{-1,0,0},,,,,{"-inf","inf"})');
    const objective = answer.at(-1);
    assert.ok(typeof objective === "number" && Math.abs(objective + 0.501) <= CLOSE_SHARE * 0.501, JSON.stringify(answer));
  });
});

describe("QUADPROG's correction of the phase-1 point", () => {
  it("hold a variable the correction carries past its bound there, so the others take up the excess", () => {
    assertClose("=QUADPROG({1,0,0;0,1,0;0,0,1},{0,0,0},,,{1,1,2;0,1,1},{1;0},{0,1})", [1, 0, 0, 0.5]);
  });

  it("zero an inequality the correction carries x past", () => {
    assertClose("=QUADPROG({0,0,0;0,0,0;0,0,0},{1,1,1},{0,0,3;-3,0,0;0,2,0},{3;-3E10;2},{0,-2,-3},-5)", [1e10, 1, 1, 1e10 + 2]);
  });

  it("stop a correction step at the first inequality or bound it reaches, not every one it would cross", () => {
    assertClose("=QUADPROG({0,0,0;0,0,0;0,0,0},{1,1,1},{0,0,3;-3,0,0;0,2,0;0,2000000,0},{3;-3E10;2;2000001},{0,-2,-3},-5)", [1e10, 1, 1, 1e10 + 2]);
    assertClose('=QUADPROG({0,0,0;0,0,0;0,0,0},{1,1,1},{0,0,3;-3,0,0;0,2,0},{3;-3E10;2},{0,-2,-3},-5,{0,"inf";0,1.0000005;0,"inf"})', [1e10, 1, 1, 1e10 + 2]);
  });

  it("release a violated inequality the correction leaves clear of while meeting a stronger one", () => {
    assertClose("=QUADPROG({0,0;0,0},{1,1},{-3,0;0,-1;0,-1},{-3E9;-1;-0.99999999})", [1e9, 1, 1e9 + 1]);
    assertClose("=QUADPROG({0,0;0,0},{1,1},{-3,0;0,-15;0,-10000000},{-3000000000;-15;-9999999})", [1e9, 1, 1e9 + 1]);
  });

  it("keep correcting after each release until the strongest inequality alone is met", () => {
    assertClose("=QUADPROG({0,0;0,0},{1,1},{-3,0;0,-1;0,-1;0,-1;0,-1},{-3000000000;-1;-0.99999999;-0.99999996;-0.99999984})", [1e9, 1, 1e9 + 1]);
  });

  it("let a variable the correction set on a bound leave it once the rows pull it inward", () => {
    assertClose(
      '=QUADPROG({0,0,0;0,0,0;0,0,0},{1,1,1},{-3,0,0;0,-1,1;0,1,-2},{-3000000000;0;-1.0000001},,,{0,"inf";0,"inf";1,"inf"})',
      [1e9, 1.0000001, 1.0000001, 1000000002.0000002],
    );
  });

  it("move a variable off its bound when holding another there needs it to", () => {
    assertClose("=QUADPROG({0,0,0,0;0,0,0,0;0,0,0,0;0,0,0,0},{1,1,1,1},{-3,0,0,0},-3000000000,{0,1,-1,1;0,-3,2,-1},{1.0000001;-2},1)", [
      1e9,
      1,
      1.0000001,
      1.0000002,
      1e9 + 3.0000003,
    ]);
  });

  it("correct the other variables beside a fixed one", () => {
    assertClose("=QUADPROG({0,0,0;0,0,0;0,0,0},{1,1,0},,,{1,1,2;0,1,1},{1;0},{0,1;0,1;0,0})", [1, 0, 0, 1]);
  });

  it("leave an entry that must stay 0 at 0 rather than at the solve's rounding", () => {
    assertClose("=QUADPROG({0,0,0;0,0,0;0,0,0},{1,1,0},{0,0,1},0,{1,1,-3;0,5,1},{1;0},{0,1})", [1, 0, 0, 1]);
  });
});

describe("QUADPROG's working set", () => {
  it("hold a blocking row that large cancelling weights leave just outside the working normals' span", () => {
    assertClose('=QUADPROG({1,0,0;0,1,0;0,0,1},{0,0,-6},{0,100,101},1,{1,1,0;33554432,33554433,1},{0;0},{"-inf","inf"})', [1, -1, 1, -4.5]);
    const linear = spilled('=QUADPROG({0,0,0;0,0,0;0,0,0},{0,0,-1},{0,100,101},1,{1,1,0;33554432,33554433,1},{0;0},{"-inf","inf"})');
    const expected = [1, -1, 1, -1];
    assert.ok(
      linear.length === expected.length && linear.every((value, at) => typeof value === "number" && Math.abs(value - (expected[at] ?? 0)) <= SLACK),
      JSON.stringify(linear),
    );
  });

  it("see a descent of unit gradient entries beside entries of large cancelling terms", () => {
    const q = "{0,0,0,0;0,0,0,0;0,0,20971520,-20971520;0,0,-20971520,20971520}";
    assert.deepEqual(spilled(`=QUADPROG(${q},{-1,1,0,0},,,{1,1,1,1},4096,{"-inf","inf"})`), ["#NUM!"]);
    assertClose(`=QUADPROG(${q},{-1,1,0,0},,,{1,1,1,1},4096,{-1,5000})`, [4099, -1, -1, -1, -4100]);
  });

  it("keep a variable held on its bound while the optimum is put back on its equalities", () => {
    assertClose('=QUADPROG({0,0,0;0,0,0;0,0,0},{-1,0,0},,,{1,-1,8;1,-1,8.00000000002;0,0,1},{0;0;0},{"-inf",1;"-inf","inf";"-inf","inf"})', [1, 1, 0, -1]);
  });

  it("see a blocking row whose approach cancels from large terms", () => {
    assertClose('=QUADPROG({0,0;0,0},{-1,-1},{8589934592,-8589934591;-8589934591,8589934592},{1;1},,,{"-inf","inf"})', [1, 1, -2]);
  });

  it("put the optimum back on a dependent equality the search's directions drifted off", () => {
    assertClose('=QUADPROG({0,0,0;0,0,0;0,0,0},{-1,0,0},{1,0,0},1,{1,-1,6;1,-1,6.000000001;0,0,1},{0;0;0},{"-inf","inf"})', [1, 1, 0, -1]);
  });

  it("let an inequality phase 1 left at equality go slack in the correction", () => {
    assertClose("=QUADPROG({0,0;0,0},{0,-1},{0,-1},0,{1,0;0,1},{1E17;1})", [1e17, 1, -1]);
  });

  it("read a normal in the span of working normals of very different sizes as dependent", () => {
    assert.deepEqual(spilled("=QUADPROG({0,0,0;0,0,0;0,0,0},{0,0,-1},,,{1,0,0;1,1E-16,0},{0;0})"), [NUM_ERROR.code]);
    assertClose("=QUADPROG({1,0,0;0,1,0;0,0,1},{0,0,-1},,,{1,0,0;1,1E-16,0},{0;0})", [0, 0, 1, -0.5]);
  });

  it("start without an inequality that only drift could reach", () => {
    assertClose('=QUADPROG({0,0;0,0},{0,-1},{0,1},5,{1,1E-15},1E15,{"-inf","inf"})', [1e15, 5, -5]);
  });

  it("answer a long table of rows without exhausting the stack", () => {
    assert.deepEqual(spilled("=QUADPROG(1,0,SEQUENCE(150000),SEQUENCE(150000))"), [0, 0]);
  });
});

describe("the feasibility and KKT checks hold a row of small figures to its own size", () => {
  const tinyRow: QuadraticProgramSpec = {
    q: [[0]],
    c: [-1],
    inequalities: { coefficients: [[1e-10]], rhs: [1e-10] },
    equalities: { coefficients: [], rhs: [] },
    bounds: [{ lower: 0, upper: 2 }],
  };

  it("pass the optimum", () => {
    checkFeasible(tinyRow, [1], "x = 1");
    checkStationary(tinyRow, [1], "x = 1");
  });

  it("reject a point past the row and a point with the row slack", () => {
    assert.throws(() => checkFeasible(tinyRow, [2], "x = 2"));
    assert.throws(() => checkStationary(tinyRow, [0], "x = 0"));
  });

  it("reject a point short of optimal beside a large variable the gradient does not depend on", () => {
    const pinnedLarge: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 0],
      ],
      c: [1, -1],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: 1e9, upper: 1e9 },
        { lower: 0, upper: 10 },
      ],
    };
    checkStationary(pinnedLarge, [1e9, 10], "x2 = 10");
    assert.throws(() => checkStationary(pinnedLarge, [1e9, 0], "x2 = 0"));
  });

  it("reject a row or gradient entry that is off beside an unrelated large one", () => {
    const unitBoxes = [
      { lower: 0, upper: 1 },
      { lower: 0, upper: 1 },
    ];
    const zero = [
      [0, 0],
      [0, 0],
    ];
    const none = { coefficients: [], rhs: [] };
    const pinnedRow: QuadraticProgramSpec = {
      q: zero,
      c: [0, 1],
      inequalities: none,
      equalities: { coefficients: [[0, 1]], rhs: [1] },
      bounds: [{ lower: 2e9, upper: 2e9 }, unitBoxes[1] ?? { lower: 0, upper: 1 }],
    };
    checkFeasible(pinnedRow, [2e9, 1], "x2 = 1");
    assert.throws(() => checkFeasible(pinnedRow, [2e9, 0], "x2 = 0"));
    const largeCost: QuadraticProgramSpec = { q: zero, c: [2e9, -1], inequalities: none, equalities: none, bounds: unitBoxes };
    checkStationary(largeCost, [0, 1], "x = [0, 1]");
    assert.throws(() => checkStationary(largeCost, [0, 0], "x = [0, 0]"));
  });

  it("reject a slack row whose large weight would certify a point far from optimal", () => {
    const nearlyParallel = 2 ** -19;
    const problem: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 0],
      ],
      c: [0, -1],
      inequalities: { coefficients: [[1, 1 + nearlyParallel]], rhs: [2 + 2 * nearlyParallel] },
      equalities: { coefficients: [[1, 1]], rhs: [2] },
      bounds: [
        { lower: 0, upper: Infinity },
        { lower: 0, upper: Infinity },
      ],
    };
    const answer = solveQuadraticProgram(problem);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkStationary(problem, answer.x, "QUADPROG's answer");
    assert.throws(() => checkStationary(problem, [1, 1], "x = [1, 1], objective −1 against −2"));
  });

  it("reject that point beside a fixed variable whose large objective terms the row does not touch", () => {
    const nearlyParallel = 2 ** -19;
    const fixedAt = 32768;
    const padded: QuadraticProgramSpec = {
      q: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 2],
      ],
      c: [0, -1, -fixedAt],
      inequalities: { coefficients: [[1, 1 + nearlyParallel, 0]], rhs: [2 + 2 * nearlyParallel] },
      equalities: { coefficients: [[1, 1, 0]], rhs: [2] },
      bounds: [
        { lower: 0, upper: Infinity },
        { lower: 0, upper: Infinity },
        { lower: fixedAt, upper: fixedAt },
      ],
    };
    const answer = solveQuadraticProgram(padded);
    assert.ok(!isSpreadsheetErrorValue(answer));
    checkStationary(padded, answer.x, "QUADPROG's answer");
    assert.throws(() => checkStationary(padded, [1, 1, fixedAt], "x = [1, 1, 32768], objective −1 against −2 on the free part"));
    const inRow: QuadraticProgramSpec = {
      ...padded,
      inequalities: { coefficients: [[1, 1.03125, 1]], rhs: [fixedAt + 2.0625] },
    };
    const inRowAnswer = solveQuadraticProgram(inRow);
    assert.ok(!isSpreadsheetErrorValue(inRowAnswer));
    checkStationary(inRow, inRowAnswer.x, "QUADPROG's answer, the fixed variable in the row");
    assert.throws(() => checkStationary(inRow, [1, 1, fixedAt], "x = [1, 1, 32768], the fixed variable in the slack row"));
  });

  it("certify an optimum held by one row beside a redundant row with slack, without splitting the weight", () => {
    const redundant: QuadraticProgramSpec = {
      q: [[0]],
      c: [-1],
      inequalities: { coefficients: [[1], [1]], rhs: [1.0000005, 1] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [{ lower: 0, upper: Infinity }],
    };
    assert.deepEqual(spilled("=QUADPROG(0,-1,{1;1},{1.0000005;1})"), [1, -1]);
    checkStationary(redundant, [1], "x = 1, held by the second row");
    assert.throws(() => checkStationary(redundant, [0.5], "x = 0.5, inside both rows"));
  });

  it("hold each x to its own box allowance, so another variable's allowance does not loosen it", () => {
    const boxes: QuadraticProgramSpec = {
      q: [
        [0, 0],
        [0, 50],
      ],
      c: [-1, 0],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: -1, upper: 0 },
        { lower: 3, upper: 4 },
      ],
    };
    const ownSlack = [0, 1e-6];
    checkFeasible(boxes, [0, 3], "x = [0, 3]", ownSlack);
    checkStationary(boxes, [0, 3], "x = [0, 3]", ownSlack);
    assert.throws(() => checkFeasible(boxes, [5e-7, 3], "x1 past its upper bound", ownSlack));
    assert.throws(() => checkStationary(boxes, [-5e-7, 3], "x1 inside its box, gradient −1", ownSlack));
  });

  it("keep a tiny weight on a large normal, and still reject a point the same normals do not certify", () => {
    const free = { lower: -Infinity, upper: Infinity };
    const zero = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    const largeEquality = (c: number[]): QuadraticProgramSpec => ({
      q: [...zero, [0, 0, 0]],
      c,
      inequalities: { coefficients: [[-2, 3, 3]], rhs: [0] },
      equalities: {
        coefficients: [
          [1e7, -3, 3],
          [-1, 3, 0],
        ],
        rhs: [0, 0],
      },
      bounds: [free, free, { lower: -Infinity, upper: 0 }],
    });
    checkStationary(largeEquality([1, -2, -1]), [0, 0, 0], "−c = row/3 + second equality/3");
    assert.throws(() => checkStationary(largeEquality([-1, 2, 1]), [0, 0, 0], "the objective falls along the feasible ray"));
  });
});

const SEED = Number(process.env["QUADPROG_SCALE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// Decimal factors round, so a rescaled program is the original only to a few ε per entry; the optimum moves that much.
const RESCALED_SHARE = 1e-7;
const ROW_DECADES = 12;
const OBJECTIVE_DECADES = 8;
// Wider variable scales would push Q's condition past the curvature that counts as none, a stated limit.
const VARIABLE_DECADES = 1;

const decade = (random: Random, decades: number): number => 10 ** (Math.floor(random() * (2 * decades + 1)) - decades);

/** The same program with each row, the objective and each variable (x = s·y) rescaled by powers of ten. */
function rescaled(problem: QuadraticProgramSpec, random: Random): { problem: QuadraticProgramSpec; objectiveFactor: number; variableScales: number[] } {
  const objectiveFactor = decade(random, OBJECTIVE_DECADES);
  const s = problem.c.map(() => decade(random, VARIABLE_DECADES));
  const rows = (given: QuadraticProgramSpec["inequalities"]): QuadraticProgramSpec["inequalities"] => {
    const factors = given.rhs.map(() => decade(random, ROW_DECADES));
    return {
      coefficients: given.coefficients.map((row, i) => row.map((value, j) => (factors[i] ?? 1) * (s[j] ?? 1) * value)),
      rhs: given.rhs.map((value, i) => (factors[i] ?? 1) * value),
    };
  };
  return {
    objectiveFactor,
    variableScales: s,
    problem: {
      q: problem.q.map((row, j) => row.map((value, k) => objectiveFactor * ((s[j] ?? 1) * (s[k] ?? 1)) * value)),
      c: problem.c.map((value, j) => objectiveFactor * (s[j] ?? 1) * value),
      inequalities: rows(problem.inequalities),
      equalities: rows(problem.equalities),
      bounds: problem.bounds.map((bound, j) => ({ lower: bound.lower / (s[j] ?? 1), upper: bound.upper / (s[j] ?? 1) })),
    },
  };
}

/** Per x, the rounding of mapping it and its bounds back from the rescaled program (bound / s, then × s): a few ε of
 *  that variable's own bound and value, so another variable's size does not loosen its box; a zero bound stays 0. */
const mappedBackSlack = (problem: QuadraticProgramSpec, x: readonly number[]): number[] =>
  problem.bounds.map((bound, j) => CLOSE_SHARE * Math.max(Math.abs(x[j] ?? 0), ...[bound.lower, bound.upper].filter(Number.isFinite).map(Math.abs)));

const magnitude = (problem: QuadraticProgramSpec, point: readonly number[]): number =>
  (1 + [...problem.q.flat(), ...problem.c].reduce((sum, value) => sum + Math.abs(value), 0)) *
  (1 + point.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0)) ** 2;

describe(`QUADPROG over rescaled generated programs (seed ${SEED}, rerun with QUADPROG_SCALE_SEED)`, () => {
  it("answers a program rescaled by powers of ten as it answers the original, feasible and stationary", () =>
    forTrials(SEED, TRIALS, (random) => {
      const { problem, point } = generatedProblem(random);
      const original = solveQuadraticProgram(problem);
      const { problem: scaled, objectiveFactor, variableScales } = rescaled(problem, random);
      const answer = solveQuadraticProgram(scaled);
      const context = `seed ${SEED} ${JSON.stringify(scaled)}`;
      // A generated program has finite boxes round a feasible point: it is feasible and bounded, so neither may fail.
      if (isSpreadsheetErrorValue(original) || isSpreadsheetErrorValue(answer)) {
        assert.fail(
          `${context}: ${isSpreadsheetErrorValue(original) ? original.code : "solved"} / ${isSpreadsheetErrorValue(answer) ? answer.code : "solved"}`,
        );
      }
      const gap = Math.abs(answer.fun / objectiveFactor - original.fun);
      assert.ok(gap <= RESCALED_SHARE * magnitude(problem, point), `${context}: ${answer.fun / objectiveFactor} vs ${original.fun}`);
      const x = answer.x.map((value, j) => value * (variableScales[j] ?? 1));
      const boxSlack = mappedBackSlack(problem, x);
      checkFeasible(problem, x, context, boxSlack);
      checkStationary(problem, x, context, boxSlack);
    }));
});
