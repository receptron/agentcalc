/**
 * QUADPROG's multipliers, as SLSQP's subproblem reads them: at the optimum of a generated program they are the
 * program's KKT multipliers, with its box written as rows (every multiplier visible) and with the box kept.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  solveQuadraticProgram,
  solveQuadraticProgramWithMultipliers,
  type QuadraticProgramSpec,
  type SolveOptions,
} from "../../src/engine/functions/quadratic-program-math.ts";
import { activeSetSearch, type ActiveSetProblem, type Constraint } from "../../src/engine/functions/active-set-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { dot, generatedProblem, times } from "./quadraticProgramGenerator.ts";
import { scaleOf, SLACK, spilled } from "./quadraticProgramChecks.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { forTrials } from "./seededRandom.ts";

const SEED = Number(process.env["QUADPROG_MULTIPLIER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// Each row scaled by a factor that is not a power of two, so a multiplier read on the unit-scaled row would be off.
const ROW_FACTOR = 3;
// Two answers agree when they differ by no more than the rounding of a few steps near 1.
const NEAR = 1e-12;
// How far an answer beside gradient entries that an equality cancels may be from its exact value.
const CANCELLED = 0.01;
// The program as QUADPROG solves it: a caller's own, so a rounding release may be certified.
const AS_QUADPROG: SolveOptions = { certifyRoundingRelease: true };
const IDENTITY_4 = [0, 1, 2, 3].map((row) => [0, 1, 2, 3].map((column) => (row === column ? 1 : 0)));
const BOX_4: [number, number][] = [
  [-2, 2],
  [-2, 0],
  [-2, 2],
  [-2, 2],
];
// The #356 program as QUADPROG hands it to the search, rows scaled by powers of two: the equality, the boxes, the two
// inequalities whose zero multipliers round negative and come back in turn at x = 0.
const CYCLING_ROWS: Constraint[] = [
  { normal: [0.25, -0.25, -1, 0.25], rhs: 0, equality: true },
  ...BOX_4.flatMap(([lower, upper], at): Constraint[] => [
    { normal: IDENTITY_4[at]?.map((entry) => -entry) ?? [], rhs: -lower, equality: false, bound: { variable: at, value: lower } },
    { normal: IDENTITY_4[at] ?? [], rhs: upper, equality: false, bound: { variable: at, value: upper } },
  ]),
  { normal: [1, 1, 0.5, -1], rhs: 0, equality: false },
  { normal: [-1, 0, 0, -1], rhs: 0, equality: false },
];

/** Whether each expected value is within NEAR of the answer's entry. */
const near = (actual: readonly CellValue[], expected: readonly number[]): void =>
  expected.forEach((value, at) => assert.ok(Math.abs(Number(actual[at]) - value) <= NEAR, JSON.stringify(actual)));

/** The program with each box side as an inequality row (scaled by ROW_FACTOR) and no box. */
function boxAsRows(problem: QuadraticProgramSpec): QuadraticProgramSpec {
  const n = problem.c.length;
  const unit = (k: number, sign: number): number[] => Array.from({ length: n }, (_, j) => (j === k ? sign * ROW_FACTOR : 0));
  const sides = problem.bounds.flatMap((bound, k) => [
    { row: unit(k, 1), level: ROW_FACTOR * bound.upper },
    { row: unit(k, -1), level: -ROW_FACTOR * bound.lower },
  ]);
  return {
    ...problem,
    inequalities: {
      coefficients: [...problem.inequalities.coefficients, ...sides.map((side) => side.row)],
      rhs: [...problem.inequalities.rhs, ...sides.map((side) => side.level)],
    },
    bounds: problem.bounds.map(() => ({ lower: -Infinity, upper: Infinity })),
  };
}

/** The program solved, its rows' multipliers checked for sign and slackness; x and Q·x + c + Σ λ·a, what the box
 *  (if any) must balance, with the rounding to allow in it. */
function checkedRows(problem: QuadraticProgramSpec): { x: number[]; residual: number[]; tolerance: number; context: string } {
  const context = `seed ${SEED} ${JSON.stringify(problem)}`;
  const solved = solveQuadraticProgramWithMultipliers(problem, AS_QUADPROG);
  assert.ok(!isSpreadsheetErrorValue(solved), context);
  const { x, inequalityMultipliers, equalityMultipliers } = solved;
  const weights = [...inequalityMultipliers, ...equalityMultipliers];
  const tolerance = SLACK * scaleOf(problem, x) * Math.max(1, ...weights.map(Math.abs));
  inequalityMultipliers.forEach((multiplier, i) => {
    const row = problem.inequalities.coefficients[i] ?? [];
    assert.ok(multiplier >= 0, `${context} inequality ${i} multiplier ${multiplier}`);
    assert.ok(multiplier * ((problem.inequalities.rhs[i] ?? 0) - dot(row, x)) <= tolerance, `${context} inequality ${i} slack`);
  });
  const rows = [...problem.inequalities.coefficients, ...problem.equalities.coefficients];
  const residual = times(problem.q, x).map((entry, k) => rows.reduce((sum, row, i) => sum + (weights[i] ?? 0) * (row[k] ?? 0), entry + (problem.c[k] ?? 0)));
  return { x, residual, tolerance, context };
}

/** The program's multipliers checked with its box kept: what is left of Q·x + c + Σ λ·a only a held box side balances. */
function assertBoxBalances(problem: QuadraticProgramSpec): void {
  const { x, residual, tolerance, context } = checkedRows(problem);
  residual.forEach((entry, k) => {
    const side = problem.bounds[k];
    assert.ok(entry <= tolerance || x[k] === side?.lower, `${context} stationarity ${k}: ${entry} off the lower side`);
    assert.ok(entry >= -tolerance || x[k] === side?.upper, `${context} stationarity ${k}: ${entry} off the upper side`);
  });
}

describe(`QUADPROG's multipliers over generated programs (seed ${SEED}, rerun with QUADPROG_MULTIPLIER_SEED)`, () => {
  it("are nonnegative on inequalities, 0 on slack rows, and make Q·x + c + Σ λ·a vanish", () =>
    forTrials(SEED, TRIALS, (random) => {
      const { residual, tolerance, context } = checkedRows(boxAsRows(generatedProblem(random).problem));
      residual.forEach((entry, k) => assert.ok(Math.abs(entry) <= tolerance, `${context} stationarity ${k}: ${entry}`));
    }));

  it("leave only what a held box side can balance where the program keeps its box", () =>
    forTrials(SEED, TRIALS, (random) => assertBoxBalances(generatedProblem(random).problem)));

  it("leave x and the objective as solveQuadraticProgram gives them, bit for bit", () =>
    forTrials(SEED, TRIALS, (random) => {
      const { problem } = generatedProblem(random);
      const plain = solveQuadraticProgram(problem, AS_QUADPROG);
      const solved = solveQuadraticProgramWithMultipliers(problem, AS_QUADPROG);
      assert.ok(!isSpreadsheetErrorValue(plain) && !isSpreadsheetErrorValue(solved), `seed ${SEED} ${JSON.stringify(problem)}`);
      assert.deepEqual({ x: solved.x, fun: solved.fun }, plain);
    }));
});

describe("QUADPROG's multipliers beside a box", () => {
  it("are the rows' own, not those of the box sides the search holds ahead of them", () => {
    // ½|x|² − 3x₁ − 3x₂ with x₁ ≤ 1 from the box and 2x₂ ≤ 2 from the row: at (1, 1) the side weighs 2 and the row 1.
    const solved = solveQuadraticProgramWithMultipliers({
      q: [
        [1, 0],
        [0, 1],
      ],
      c: [-3, -3],
      inequalities: { coefficients: [[0, 2]], rhs: [2] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: 0, upper: 1 },
        { lower: 0, upper: 5 },
      ],
    });
    assert.deepEqual(solved, { x: [1, 1], fun: -5, inequalityMultipliers: [1], equalityMultipliers: [] });
  });
});

describe("QUADPROG's multipliers where a solve rounds an exact 0 below it", () => {
  // Only x = 0 is feasible; at the start two multipliers are exactly 0 on gradient entries with no rounding of their own.
  const pinned: QuadraticProgramSpec = {
    q: [
      [25, 14, 28],
      [14, 8, 16],
      [28, 16, 32],
    ],
    c: [0, -5, 0],
    inequalities: {
      coefficients: [
        [4, 1, -3],
        [4, 1, 3],
        [-1, 0, 0],
      ],
      rhs: [2, 1, 0],
    },
    equalities: { coefficients: [[-1, 3, 4]], rhs: [0] },
    bounds: [
      { lower: -2, upper: 1 },
      { lower: -2, upper: 0 },
      { lower: 0, upper: 0 },
    ],
  };

  it("keeps the side it holds, and answers the one feasible point", () => {
    assert.deepEqual(solveQuadraticProgram(pinned, AS_QUADPROG), { x: [0, 0, 0], fun: 0 });
    assertBoxBalances(pinned);
  });

  it("still releases a side whose multiplier is negative beyond rounding", () => {
    // ½x² − x from x = 0 on its lower side: the side's multiplier is −1, so the search leaves it for x = 1.
    const released = solveQuadraticProgram({
      q: [[1]],
      c: [-1],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [], rhs: [] },
      bounds: [{ lower: 0, upper: 5 }],
    });
    assert.deepEqual(released, { x: [1], fun: -0.5 });
  });
});

describe("QUADPROG's multipliers beside an equality that cancels large gradient entries", () => {
  // c of opposite large entries cancelled by x = y: on x = y the objective is t² − 2t, least at t = 1, and y ≥ 0 weighs −2.
  it("leaves the start for the minimum in QUADPROG", () => {
    near(spilled("=QUADPROG({1,0;0,1},{70268744177663,-70268744177665},,,{3,-3},0,{0,1})"), [1, 1]);
  });

  it("leaves the start for the minimum in MINIMIZE's subproblems", () => {
    near(spilled("=MINIMIZE(LAMBDA(p,70268744177664*(INDEX(p,1)-INDEX(p,2))-SUM(p)),{0,0},0,1,,,,{3,-3},0)"), [1, 1, -2]);
  });

  it("descends where the exact multiplier is a fraction a large gradient entry beside it rounds", () => {
    // On (21t, 17t) the objective is 365t² − 34t, least at t = 17/365; the large entries cost digits there (#292).
    const t = 17 / 365;
    const answer = spilled("=QUADPROG({1,0;0,1},{56926316715251,-70320744177665},,,{17,-21},0,{0,1})");
    [21 * t, 17 * t, 365 * t * t - 34 * t].forEach((value, at) => assert.ok(Math.abs(Number(answer[at]) - value) <= CANCELLED, JSON.stringify(answer)));
  });
});

describe("QUADPROG's search where a release is rounding", () => {
  // Each program's only feasible point or minimum is 0 with y ≤ 0 held; a row's multiplier is 0 solved as a tiny negative.
  it("stops at the minimum where the rows leave a one-unit shortfall", () => {
    assert.deepEqual(spilled("=QUADPROG({1,0,0;0,1,0;0,0,1},{0,-3,0},{0,0,-3},0,{-1,3,1},0,{-2,1;-2,0;-1,1})"), [0, 0, 0, 0]);
  });

  it("stops at the minimum beside nearly parallel rows", () => {
    assert.deepEqual(spilled("=QUADPROG({1,0,0;0,1,0;0,0,1},{0,-3,0},{9,0,3.000001},0,{9,4,3},0,{-1,1;-1,0;-1,1})"), [0, 0, 0, 0]);
  });

  it("stops at the minimum where two rows released at one point take turns coming back", () => {
    // Both inequalities weigh 0 solved as tiny negatives: each is released, the zero-length steps re-add them in turn.
    assert.deepEqual(
      spilled("=QUADPROG({1,0,0,0;0,1,0,0;0,0,1,0;0,0,0,1},{0,-5,0,0},{4,4,2,-4;-2,0,0,-2},{0;0},{1,-1,-4,1},0,{-2,2;-2,0;-2,2;-2,2})"),
      [0, 0, 0, 0, 0],
    );
  });

  it("does not answer 0 where a row joining at 0 turns another multiplier negative", () => {
    // From 0, w ≥ 0 gives way to w ≤ z at length 0, after which z ≥ 0 weighs −1, so 0 is no minimum (the minimum is at
    // (1/3, 0, 1/3, 1/3)); the search cannot settle these, so an error as on main, never the false optimum 0.
    [
      "=QUADPROG({1,0,0,0;0,1,0,0;0,0,1,0;0,0,0,1},{0,-5,0,-1},{0,0,-1,1},0,{-1,3,1,0},0,{-2,2;-2,0;0,2;0,2})",
      "=MINIMIZE(LAMBDA(p,-5*INDEX(p,2)-INDEX(p,4)),{0,0,0,0},-2,2,,{0,1,0,0;0,0,-1,0;0,0,0,-1;0,0,-1,1},{0;0;0;0},{-1,3,1,0},0)",
    ].forEach((formula) => assert.deepEqual(spilled(formula), ["#NUM!"], formula));
  });

  it("does not take back a release whose exact multiplier is negative, even where the rounded step turns back", () => {
    // Along a feasible line from 0 each objective falls (z ≥ 0 weighs exactly −1); the search cannot settle these, so
    // an error as on main, never the false optimum 0.
    [
      "=QUADPROG({1,0,0;0,1,0;0,0,1},{0,-1E33,-1},{0,3,0;0,0,-1},{0;0},{3,3,9},0,{-2,2;-2,2;-2,2})",
      "=MINIMIZE(LAMBDA(p,-1E33*INDEX(p,2)-INDEX(p,3)),{0,0,0},-2,2,,{0,3,0;0,0,-1},{0;0},{3,3,9},0)",
      "=QUADPROG({1,0,0;0,1,0;0,0,1},{0,-1E33,-1},{0,7,0;0,0,-1},{0;0},{1,10,2},0,{-2,2;-2,2;-2,2})",
      "=MINIMIZE(LAMBDA(p,-1E33*INDEX(p,2)-INDEX(p,3)),{0,0,0},-2,2,,{0,7,0;0,0,-1},{0;0},{1,10,2},0)",
      "=QUADPROG({1,0,0;0,1,0;0,0,1},{0,-1E50,-1},{0,3,0;0,0,-1},{0;0},{1,3,1},0,{-2,2;-2,2;-2,2})",
      "=MINIMIZE(LAMBDA(p,-1E50*INDEX(p,2)-INDEX(p,3)),{0,0,0},-2,2,,{0,3,0;0,0,-1},{0;0},{1,3,1},0)",
    ].forEach((formula) => assert.deepEqual(spilled(formula), ["#NUM!"], formula));
  });

  it("takes the full step where the released row lies beyond it", () => {
    // The last row's slack is one ε, so the full step never reaches it; main drops that row and keeps y ≤ 0.
    const found = activeSetSearch(
      {
        q: IDENTITY_4,
        scale: 1,
        c: [0, -5, 0, -1],
        constraints: [
          { normal: [-0.25, 0.75, 1, 0], rhs: 0, equality: true },
          { normal: [0, 0, 0, 1], rhs: 1, equality: true },
          { normal: [0, 1, 0, 0], rhs: 0, equality: false },
          { normal: [0, 0, -1, 1], rhs: 1 + Number.EPSILON, equality: false },
        ],
      },
      { x: [0, 0, 0, 1], drift: [0, 0, 0, 0] },
    );
    assert.ok(typeof found === "object" && !isSpreadsheetErrorValue(found), JSON.stringify(found));
    assert.deepEqual(found.working, [0, 1, 2]);
    assert.ok((found.x[2] ?? 0) < 0, JSON.stringify(found));
  });

  it("still releases a row whose multiplier is negative while a large gradient entry is held", () => {
    near(spilled("=QUADPROG({1,0;0,1},{-1,-2E16},{-9,2;0,7},{0;0},,,{-2,2;-2,2})"), [1, 0, -0.5]);
    near(spilled("=MINIMIZE(LAMBDA(p,-INDEX(p,1)-2E16*INDEX(p,2)),{0,0},-1,1,,{-9,2;0,7},{0;0})"), [1, 0, -1]);
  });
});

describe("the active-set search's releases at one point", () => {
  it("forgets the releases made at a point once a step moves x, by a share or by snapping to a bound", () => {
    // ½x² − 2x over 0 ≤ x ≤ u from 0: the minimum 2 inside, else the upper bound; the smallest u's share underflows.
    const cases: [number, number][] = [
      [3, 2],
      [1, 1],
      [Number.MIN_VALUE, Number.MIN_VALUE],
    ];
    cases.forEach(([upper, expected]) => {
      const found = activeSetSearch(
        {
          q: [[1]],
          scale: 1,
          c: [-2],
          constraints: [
            { normal: [-1], rhs: 0, equality: false, bound: { variable: 0, value: 0 } },
            { normal: [1], rhs: upper, equality: false, bound: { variable: 0, value: upper } },
          ],
        },
        { x: [0], drift: [0] },
      );
      assert.ok(typeof found === "object" && !isSpreadsheetErrorValue(found), JSON.stringify(found));
      assert.deepEqual([found.x, found.released], [[expected], []], `${upper}`);
    });
  });

  it("asks whether the program is exact at most once in a search", () => {
    const asked = { count: 0 };
    const found = activeSetSearch(
      {
        q: IDENTITY_4,
        scale: 1,
        c: [0, -5, 0, 0],
        constraints: CYCLING_ROWS,
        isExactProgram: () => {
          asked.count += 1;
          return false;
        },
      },
      { x: [0, 0, 0, 0], drift: [0, 0, 0, 0] },
    );
    assert.deepEqual([found, asked.count], [NUM_ERROR, 1]);
  });

  it("checks a working set for a vertex only once it has n rows, and once per x", () => {
    const checked: number[][] = [];
    const found = activeSetSearch(
      {
        q: IDENTITY_4,
        scale: 1,
        c: [0, -5, 0, 0],
        constraints: CYCLING_ROWS,
        isExactProgram: () => true,
        isExactVertex: (working) => {
          checked.push([...working].sort((a, b) => a - b));
          return false;
        },
      },
      { x: [0, 0, 0, 0], drift: [0, 0, 0, 0] },
    );
    assert.deepEqual([found, checked], [NUM_ERROR, [[0, 4, 9, 10]]]);
  });
});

const unit7 = (at: number, sign: number): number[] => Array.from({ length: 7 }, (_, k) => (k === at ? sign : 0));

/** x0, x1 and x2 held at 1 ahead of #356's rows on the last four coordinates, then a row x0 meets within rounding. */
function heldAheadOfCycling(isExactProgram: () => boolean): ActiveSetProblem {
  const lifted = [0, 4, 9, 10].map((index): Constraint => {
    const { normal, rhs, equality } = CYCLING_ROWS[index] ?? { normal: [], rhs: 0, equality: false };
    return { normal: [0, 0, 0, ...normal], rhs, equality };
  });
  const constraints: Constraint[] = [
    { normal: unit7(0, -1), rhs: -1, equality: false },
    { normal: unit7(1, 1), rhs: 1, equality: true },
    { normal: unit7(2, 1), rhs: 1, equality: true },
    ...lifted,
    { normal: [1, 2 ** -54, -1, 0, 0, 0, 0], rhs: 2 ** -54, equality: false },
  ];
  return { q: [0, 1, 2, 3, 4, 5, 6].map((at) => unit7(at, 1)), scale: 1, c: [-2, -1, -1, 0, -5, 0, 0], constraints, isExactProgram };
}

describe("QUADPROG's search asks whether the program is exact once", () => {
  it("asks once where a held row's step and a release certificate both reach an exact vertex", () => {
    const asked = { count: 0 };
    const problem = heldAheadOfCycling(() => {
      asked.count += 1;
      return true;
    });
    const found = activeSetSearch(problem, { x: [1, 1, 1, 0, 0, 0, 0], drift: Array.from({ length: 7 }, () => 1e-14) });
    assert.ok(typeof found === "object" && !isSpreadsheetErrorValue(found), JSON.stringify(found));
    assert.deepEqual([found.certified, asked.count], [true, 1]);
  });
});

describe("QUADPROG's search where a release would be taken back short of an exact optimum", () => {
  it("does not take back a release from a row x is only within rounding of", () => {
    // w − z ≤ 1E16 + 100 has slack 100 at the start, and leaving it lowers the objective (to z = −100 on
    // −9x + 6y + z = 0); the search cannot settle this, so an error as on main, never the false optimum 0.
    const formula =
      "=QUADPROG({1,0,0,0;0,1,0,0;0,0,1,0;0,0,0,0},{0,-1e+100,512,0},{0,1,0,0;0,0,-1,1},{0;10000000000000100},{-9,6,1,0;0,0,0,1},{0;1E16},{-2000,2000;-2,0;-200,200;1E16,1E16})";
    assert.deepEqual(spilled(formula), ["#NUM!"]);
  });

  it("does not answer a vertex where another working row's exact multiplier is negative", () => {
    // u = v = t is feasible and lowers each objective; at 0 the lower bound on u weighs exactly −2, hidden by its
    // rounding, so an error as on main, never the false optimum 0.
    [
      "=QUADPROG({1,0,0,0,0;0,1,0,0,0;0,0,1,0,0;0,0,0,1,0;0,0,0,0,1},{0,-5,0,70368744177663,-70368744177665},,,{-1,3,4,0,0;0,0,0,1,-1},{0;0},{-2,2;-2,0;0,2;0,1;0,1})",
      "=MINIMIZE(LAMBDA(p,-5*INDEX(p,2)+2^46*(INDEX(p,4)-INDEX(p,5))-INDEX(p,4)-INDEX(p,5)),{0,0,0,0,0},-2,2,,{0,1,0,0,0;0,0,-1,0,0;0,0,0,-1,0;0,0,0,0,-1},{0;0;0;0},{-1,3,4,0,0;0,0,0,1,-1},{0;0})",
    ].forEach((formula) => assert.deepEqual(spilled(formula), ["#NUM!"], formula));
  });

  it("does not answer a vertex another working row's negative multiplier leaves after a second release", () => {
    // The two lower bounds on the 2⁴⁶-weighted pair weigh −2 and −1 at the point a second release reaches; setting
    // both to 1 lowers the objective, so an error as on main.
    const formula =
      "=QUADPROG({1,0,0,0,0,0;0,1,0,0,0,0;0,0,1,0,0,0;0,0,0,1,0,0;0,0,0,0,1,0;0,0,0,0,0,1},{0,-5,0,70368744177663,-70368744177665,-1},{0,0,-1,0,0,1},0,{-1,3,1,0,0,0;0,0,0,1,-1,0},{0;0},{-2,2;-2,0;0,2;0,1;0,1;0,2})";
    assert.deepEqual(spilled(formula), ["#NUM!"]);
  });

  it("keeps main's answer where the side x is fixed by carries the multiplier the other side cannot", () => {
    // Coordinate 4 is fixed at 0 and 5 equals it, so 0 is the unique minimum of ½‖x‖² − 5y with y ≤ 0.
    const formula =
      "=QUADPROG({1,0,0,0,0;0,1,0,0,0;0,0,1,0,0;0,0,0,1,0;0,0,0,0,1},{0,-5,0,70368744177663,-70368744177665},{0,1,0,0,0},0,{-7,4,1,0,0;0,0,0,1,-1},{0;0},{-2,2;-2,2;0,2;0,0;0,1})";
    assert.deepEqual(spilled(formula), [0, 0, 0, 0, 0, 0]);
  });

  it("does not answer a point that misses a row outside the working set", () => {
    // w = 1 and y ≤ 0 force w − y ≥ 1, past the row's 0.99999999999999: the program is infeasible, an error as on main.
    const formula = "=QUADPROG({1,0,0,0;0,1,0,0;0,0,1,0;0,0,0,0},{0,-5,0,0},{0,-1,0,1},0.99999999999999,{-1,3,4,0;0,0,0,1},{0;1},{-2000,2000;-200,0;0,2;1,1})";
    assert.deepEqual(spilled(formula), ["#NUM!"]);
  });

  it("does not answer where Q curves down within its rounding allowance", () => {
    // Along (0, 0, 0, w) the objective is −5E-13·w²: unbounded, and below the start with w bounded, so an error as on main.
    [
      '=QUADPROG({1,0,0,0;0,1,0,0;0,0,1,0;0,0,0,-1E-12},{0,-5,0,0},,,{-1,3,4,0},0,{-2,2;-2,0;0,2;0,"inf"})',
      "=QUADPROG({1,0,0,0;0,1,0,0;0,0,1,0;0,0,0,-1E-12},{0,-5,0,0},,,{-1,3,4,0},0,{-2,2;-2,0;0,2;0,1E8})",
    ].forEach((formula) => assert.deepEqual(spilled(formula), ["#NUM!"], formula));
  });

  it("does not answer where a row's scaling loses an entry the search then cannot see", () => {
    // Scaled to a unit row, 1E200·u − 1E-130·v = 0 loses v, though v = 1E160 with u to match lowers the objective.
    const formula =
      "=QUADPROG({1,0,0,0,0;0,1,0,0,0;0,0,1,0,0;0,0,0,0,0;0,0,0,0,0},{0,-5,0,-1E200,0},,,{-1,3,4,0,0;0,0,0,1E200,-1E-130},{0;0},{-2,2;-2,0;0,2;-2,2;0,1E160})";
    assert.deepEqual(spilled(formula), ["#NUM!"]);
  });
});

const BOX_2 = { lower: -2, upper: 2 };

// ½|x|² + c·x at 0 over a·(−x + 3y + 4z) = 0, y ≤ 0 and −z ≤ 0, its equality row scaled far up by the search.
const tinyRowProgram = (a: number, cx: number): QuadraticProgramSpec => ({
  q: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  c: [cx, -5 * 2 ** 256, 0],
  inequalities: {
    coefficients: [
      [0, 1, 0],
      [0, 0, -1],
    ],
    rhs: [0, 0],
  },
  equalities: { coefficients: [[-a, 3 * a, 4 * a]], rhs: [0] },
  bounds: [BOX_2, BOX_2, BOX_2],
});

describe("what QUADPROG reports at a point it certifies", () => {
  it("sums the objective exactly where its terms cancel", () => {
    // Both fixed coordinates at t = 2²⁵: the linear term cancels 2.5t², leaving ½·2⁻⁵²·t² = 0.125.
    const t = 2 ** 25;
    const fixed = { lower: t, upper: t };
    const program: QuadraticProgramSpec = {
      q: [
        [1, 0, 0, 0, 0],
        [0, 1, 0, 0, 0],
        [0, 0, 1, 0, 0],
        [0, 0, 0, 1.5, 1],
        [0, 0, 0, 1, 1.5 + 2 ** -52],
      ],
      c: [0, -5, 0, -41943040, -41943040],
      inequalities: { coefficients: [], rhs: [] },
      equalities: { coefficients: [[-1, 3, 4, 0, 0]], rhs: [0] },
      bounds: [BOX_2, { lower: -2, upper: 0 }, { lower: 0, upper: 2 }, fixed, fixed],
    };
    assert.deepEqual(solveQuadraticProgram(program, AS_QUADPROG), { x: [0, 0, 0, t, t], fun: 0.125 });
  });

  it("does not answer where Q as given is not the symmetric curvature the search used", () => {
    // The skew pair ±1E-15 symmetrises to the identity, which would certify 0; Q as given is not that, so main's error.
    assert.deepEqual(spilled("=QUADPROG({1,1E-15,0;-1E-15,1,0;0,0,1},{0,-5,0},,,{-1,3,4},0,{-2,2;-2,0;0,2})"), ["#NUM!"]);
  });

  it("leaves MINIMIZE's subproblems on main's path", () => {
    // Its subproblem is a program MINIMIZE built, not the one a caller gave, so it is never certified.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,-5*INDEX(p,2)),{0,0,0},-2,2,,{0,1,0;0,0,-1},{0;0},{-1,3,4},0)"), ["#NUM!"]);
  });
});

// ½|x|² + c·x over −x + 3y + 4z = 0, w = −1, y ≤ 0 and −z ≤ 0.
const OFF_ORIGIN_PROGRAM: QuadraticProgramSpec = {
  q: [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ],
  c: [0, -5, 0, 2],
  inequalities: {
    coefficients: [
      [0, 1, 0, 0],
      [0, 0, -1, 0],
    ],
    rhs: [0, 0],
  },
  equalities: {
    coefficients: [
      [-1, 3, 4, 0],
      [0, 0, 0, 1],
    ],
    rhs: [0, -1],
  },
  bounds: [BOX_2, BOX_2, BOX_2, BOX_2],
};

describe("the multipliers at a point QUADPROG's search certifies", () => {
  it("gives each held row's exact multiplier, however far its row was scaled", () => {
    // Stationarity: cx − a·λ = 0, −5·2²⁵⁶ + 3a·λ + μ₁ = 0, 4a·λ − μ₂ = 0.
    [Number.MIN_VALUE, 2 ** -100].forEach((a) => {
      const zero = solveQuadraticProgramWithMultipliers(tinyRowProgram(a, 0), AS_QUADPROG);
      assert.ok(!isSpreadsheetErrorValue(zero), JSON.stringify(zero));
      assert.deepEqual([zero.equalityMultipliers, zero.inequalityMultipliers], [[0], [5 * 2 ** 256, 0]], `a ${a}`);
      const unit = solveQuadraticProgramWithMultipliers(tinyRowProgram(a, a), AS_QUADPROG);
      assert.ok(!isSpreadsheetErrorValue(unit), JSON.stringify(unit));
      assert.deepEqual([unit.equalityMultipliers, unit.inequalityMultipliers], [[1], [5 * 2 ** 256, 4 * a]], `a ${a}`);
    });
  });

  it("gives exact multipliers at a certified point away from the origin", () => {
    // At (0, 0, 0, −1): w's row weighs −(w + 2) = −1, so its gradient enters the multipliers.
    const solved = solveQuadraticProgramWithMultipliers(OFF_ORIGIN_PROGRAM, AS_QUADPROG);
    assert.deepEqual(solved, { x: [0, 0, 0, -1], fun: -1.5, equalityMultipliers: [0, -1], inequalityMultipliers: [5, 0] });
  });

  it("answers the point on the sheet but #NUM! from the multiplier helper where a held row's weight overflows", () => {
    // Stationarity forces the equality's weight to 0, so the row a·y ≤ 0 weighs 5 / a, which rounds to infinity at 2⁻¹⁰⁷⁴.
    const program = (a: number): QuadraticProgramSpec => ({
      q: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      c: [0, -5, 0],
      inequalities: {
        coefficients: [
          [0, a, 0],
          [0, 0, -1],
        ],
        rhs: [0, 0],
      },
      equalities: { coefficients: [[-1, 3, 4]], rhs: [0] },
      bounds: [BOX_2, BOX_2, BOX_2],
    });
    assert.deepEqual(spilled("=QUADPROG({1,0,0;0,1,0;0,0,1},{0,-5,0},{0,5e-324,0;0,0,-1},{0;0},{-1,3,4},0,{-2,2;-2,2;-2,2})"), [0, 0, 0, 0]);
    assert.deepEqual(solveQuadraticProgramWithMultipliers(program(Number.MIN_VALUE), AS_QUADPROG), NUM_ERROR);
    assert.deepEqual(solveQuadraticProgramWithMultipliers(program(2 ** -1021), AS_QUADPROG), {
      x: [0, 0, 0],
      fun: 0,
      equalityMultipliers: [0],
      inequalityMultipliers: [5 * 2 ** 1021, 0],
    });
  });
});
