// QUADPROG, which Excel and Google Sheets do not have. Checked against cvxpy 1.9.4 with Clarabel (fixtures/
// quadratic-program-reference.json, from tests/tools/generate_quadratic_program_reference.py): the status always, the
// objective at an optimum, and x where Q is positive definite (the minimiser is unique there). Then the argument rules
// both ways, and generated properties, which print their seed; rerun one with QUADPROG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { boundedLeastSquares } from "../../src/engine/functions/bounded-least-squares-math.ts";
import { solveQuadraticProgram, type QuadraticOptimum, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// Clarabel stops at its own tolerance; relative to max(1, |value|). Its x is looser than its objective: where the
// objective is flat to first order, an objective error δ leaves x off by about √δ.
const PINNED = 1e-9;
const PINNED_X = 1e-5;
const SEED = Number(process.env["QUADPROG_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// How far a generated optimum may leave a constraint, break a KKT condition, or lose to a sampled point, per unit scale.
const SLACK = 1e-9;
const SAMPLED_POINTS = 20;

interface ReferenceCase {
  label: string;
  formula: string;
  status: string;
  fun?: number;
  x?: number[];
  unique?: boolean;
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "status") === "string" &&
  (Reflect.get(value, "status") !== "optimal" ||
    (typeof Reflect.get(value, "fun") === "number" && isNumbers(Reflect.get(value, "x")) && typeof Reflect.get(value, "unique") === "boolean"));

const cases = referenceCases("quadratic-program-reference.json", isReferenceCase);
const spilled = (formula: string): CellValue[] => spilledBeside(formula, [[""]]).flat();
const near = (actual: CellValue | undefined, expected: number, share = PINNED): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= share * Math.max(1, Math.abs(expected));
const ERROR_OF_STATUS: Record<string, string> = { infeasible: NA_ERROR.code, unbounded: NUM_ERROR.code };

function checkReference(each: ReferenceCase): void {
  const answer = spilled(each.formula);
  if (each.status !== "optimal") {
    assert.deepEqual(answer, [ERROR_OF_STATUS[each.status]]);
    return;
  }
  const x = each.x ?? [];
  assert.equal(answer.length, x.length + 1, JSON.stringify(answer));
  assert.ok(near(answer[x.length], each.fun ?? Number.NaN), `objective ${String(answer[x.length])} vs ${String(each.fun)}`);
  if (each.unique !== true) return;
  x.forEach((value, at) => assert.ok(near(answer[at], value, PINNED_X), `x${at}: ${String(answer[at])} vs ${value}`));
}

describe("QUADPROG against cvxpy 1.9.4 (Clarabel)", () => {
  cases.forEach((each) => {
    it(each.label, () => checkReference(each));
  });
  it("holds unique, non-unique, infeasible and unbounded cases", () => {
    const has = (check: (each: ReferenceCase) => boolean): boolean => cases.some(check);
    assert.ok(has((each) => each.unique === true) && has((each) => each.unique === false));
    assert.ok(has((each) => each.status === "infeasible") && has((each) => each.status === "unbounded"));
  });
});

describe("QUADPROG's arguments", () => {
  it("spill x, then the objective, down a column when c is one, else along a row", () => {
    assert.deepEqual(spilled("=QUADPROG({2,0;0,2}, {-2,-4})"), [1, 2, -5]);
    assert.deepEqual(
      spilledBeside("=QUADPROG({2,0;0,2}, {-2;-4})", [[""], [""], [""]]).map((row) => row.filter((cell) => cell !== "")),
      [[1], [2], [-5]],
    );
  });

  it("read blank cells as 0, left-out rows as none, and LINPROG's bounds", () => {
    assert.deepEqual(
      spilledBeside("=QUADPROG(A1:B2, {-2,-4})", [
        [2, ""],
        ["", 2],
      ])
        .flat()
        .filter((cell) => cell !== ""),
      [1, 2, -5],
    );
    assert.deepEqual(spilled('=QUADPROG({2,0;0,2}, {2,-4}, , , , , {"-inf","inf"})'), [-1, 2, -5]);
    assert.deepEqual(spilled("=QUADPROG({2,0;0,2}, {2,-4})"), [0, 2, -4]);
    assert.deepEqual(spilled("=QUADPROG({2,0;0,2}, {-2,-4}, , , , , {0,1;0,1})"), [1, 1, -4]);
    assert.deepEqual(spilled("=QUADPROG({2,0;0,2}, {-2,-4}, , , {1,1}, 1)"), [0, 1, -3]);
  });

  it("take the issue's minimum-variance formula over a range of returns", () => {
    const returns = [
      [0.01, 0.02, -0.01],
      [0.03, -0.01, 0.0],
      [-0.02, 0.01, 0.02],
      [0.0, 0.03, -0.02],
    ];
    const answer = spilledBeside("=QUADPROG(2*COVMATRIX(A1:C4), {0,0,0}, , , {1,1,1}, 1, {0,1})", returns)
      .flat()
      .filter((cell) => cell !== "");
    assert.equal(answer.length, 4, JSON.stringify(answer));
    const weights = answer.slice(0, 3).map(Number);
    assert.ok(Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 1) < SLACK && weights.every((weight) => weight >= 0 && weight <= 1));
  });
});

describe("QUADPROG's errors", () => {
  it("answer #VALUE! when sizes disagree, Q is not square or not symmetric, or a cell is text", () => {
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {1,2,3})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0,0;0,1,0}, {1,2})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,2;0,1}, {0,0})"), VALUE_ERROR.code);
    assert.equal(formulaValue('=QUADPROG({1,"a";0,1}, {0,0})'), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, {1,1}, {1;2})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, {1,1})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, , , , , {1,2,3})"), VALUE_ERROR.code);
  });

  it("answer an error cell's own error", () => {
    assert.deepEqual(
      spilledBeside("=QUADPROG(A1:B2, {0,0})", [
        [1, 0],
        [0, "=NA()"],
      ])
        .flat()
        .filter((cell) => cell !== ""),
      ["#N/A"],
    );
    assert.deepEqual(
      spilledBeside("=QUADPROG({1,0;0,1}, A1:B1)", [[1, "=1/0"]])
        .flat()
        .filter((cell) => cell !== ""),
      ["#DIV/0!"],
    );
  });

  it("answer #NUM! for an indefinite Q or an unbounded program, #N/A for an infeasible one", () => {
    assert.equal(formulaValue("=QUADPROG({1,2;2,1}, {0,0})"), NUM_ERROR.code);
    assert.equal(formulaValue("=QUADPROG(-1, 0, , , , , {-1,1})"), NUM_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({0,0;0,0}, {-1,-1})"), NUM_ERROR.code);
    assert.equal(formulaValue("=QUADPROG({1,0;0,1}, {0,0}, {1,1}, {-1})"), NA_ERROR.code);
    assert.equal(formulaValue("=QUADPROG(1, 0, , , , , {2,1})"), NA_ERROR.code);
  });
});

describe("QUADPROG under rounding", () => {
  it("keep x exactly on a bound that a row holds it at too", () => {
    // 2·x1 + x2 ≤ 7 and x2 ≤ 1 both hold x2 at 1 once x1 = 3; through the row's arithmetic x2 came out 1 + 2⁻⁵².
    assert.deepEqual(spilled("=QUADPROG({9,0;0,0}, {-3,-4}, {2,1;4,-5}, {7;18}, , , {3,4;-3,1})"), [3, 1, 27.5]);
  });

  it("accept a semidefinite Q whose rounding leaves an eigenvalue just below 0", () => {
    // [[1, 1+ε], [1+ε, 1]] has eigenvalues 2+ε and −ε: within rounding of semidefinite. The optimum, x = (2, −2), is −2.
    const answer = solveQuadraticProgram(
      spec(
        [
          [1, 1 + Number.EPSILON],
          [1 + Number.EPSILON, 1],
        ],
        [-1, 0],
        [-2, -2],
        [2, 2],
      ),
    );
    assert.ok(!isSpreadsheetErrorValue(answer) && near(answer.fun, -2), JSON.stringify(answer));
  });
});

/** A box-only program. */
function spec(q: number[][], c: number[], lower: number[], upper: number[]): QuadraticProgramSpec {
  return {
    q,
    c,
    inequalities: { coefficients: [], rhs: [] },
    equalities: { coefficients: [], rhs: [] },
    bounds: lower.map((low, at) => ({ lower: low, upper: upper[at] ?? Infinity })),
  };
}

const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0), 0);
const times = (matrix: number[][], vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));
const objective = (problem: QuadraticProgramSpec, x: readonly number[]): number => dot(x, times(problem.q, x)) / 2 + dot(problem.c, x);
const small = (random: Random): number => Math.floor(random() * 11) - 5;
const drawn = (random: Random, rows: number, columns: number): number[][] =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => small(random)));
const transposed = (matrix: number[][], columns: number): number[][] => Array.from({ length: columns }, (_, j) => matrix.map((row) => row[j] ?? 0));

/** A program built round a feasible point: Q = BᵀB (rank possibly short), rows the point meets, a box about it. */
function generatedProblem(random: Random): { problem: QuadraticProgramSpec; point: number[] } {
  const n = 1 + Math.floor(random() * 5);
  const b = drawn(random, Math.floor(random() * (n + 2)), n);
  const q = transposed(b, n).map((row) => transposed(b, n).map((other) => dot(row, other)));
  const point = Array.from({ length: n }, () => Math.floor(random() * 6) - 2);
  const inequalities = drawn(random, Math.floor(random() * 5), n);
  const equalities = drawn(random, Math.floor(random() * Math.min(n, 3)), n);
  const bounds = point.map((value) => ({ lower: value - Math.floor(random() * 3), upper: value + Math.floor(random() * 3) }));
  const slack = (): number => (random() < 1 / 3 ? 0 : 1 + Math.floor(random() * 3));
  return {
    problem: {
      q,
      c: point.map(() => small(random)),
      inequalities: { coefficients: inequalities, rhs: inequalities.map((row) => dot(row, point) + slack()) },
      equalities: { coefficients: equalities, rhs: equalities.map((row) => dot(row, point)) },
      bounds,
    },
    point,
  };
}

const scaleOf = (problem: QuadraticProgramSpec, x: readonly number[]): number =>
  Math.max(1, ...problem.q.flat().map(Math.abs), ...problem.c.map(Math.abs)) * Math.max(1, ...x.map(Math.abs)) * x.length;

/** x meets every row and box, within rounding. */
function checkFeasible(problem: QuadraticProgramSpec, x: readonly number[], scale: number): void {
  problem.inequalities.coefficients.forEach((row, at) =>
    assert.ok(dot(row, x) <= (problem.inequalities.rhs[at] ?? 0) + SLACK * scale, `seed ${SEED} row ${at}`),
  );
  problem.equalities.coefficients.forEach((row, at) =>
    assert.ok(Math.abs(dot(row, x) - (problem.equalities.rhs[at] ?? 0)) <= SLACK * scale, `seed ${SEED} equality ${at}`),
  );
  problem.bounds.forEach((bound, at) => assert.ok((x[at] ?? 0) >= bound.lower && (x[at] ?? 0) <= bound.upper, `seed ${SEED} x${at} in its box`));
}

/** The KKT conditions at x: −(Q·x + c) is a combination of the active normals, ≥ 0 on inequalities, by NNLS. */
function checkStationary(problem: QuadraticProgramSpec, x: readonly number[], scale: number): void {
  const n = x.length;
  const isActive = (row: readonly number[], rhs: number): boolean => Math.abs(dot(row, x) - rhs) <= SLACK * scale;
  const inequalityNormals = problem.inequalities.coefficients.filter((row, at) => isActive(row, problem.inequalities.rhs[at] ?? 0));
  const unit = (at: number, sign: number): number[] => Array.from({ length: n }, (_, j) => (j === at ? sign : 0));
  const boxNormals = problem.bounds.flatMap((bound, at) => [...(x[at] === bound.lower ? [unit(at, -1)] : []), ...(x[at] === bound.upper ? [unit(at, 1)] : [])]);
  const signed = problem.equalities.coefficients.flatMap((row) => [row, row.map((value) => -value)]);
  const normals = [...inequalityNormals, ...boxNormals, ...signed];
  const gradient = times(problem.q, x).map((value, at) => -(value + (problem.c[at] ?? 0)));
  const residual =
    normals.length === 0
      ? Math.hypot(...gradient)
      : boundedLeastSquares(
          transposed(normals, n),
          gradient,
          normals.map(() => 0),
          normals.map(() => Infinity),
        );
  const norm = typeof residual === "number" ? residual : isSpreadsheetErrorValue(residual) ? Infinity : residual.residualNorm;
  assert.ok(norm <= SLACK * scale, `seed ${SEED} KKT residual ${norm}`);
}

function checkOptimal(problem: QuadraticProgramSpec, point: number[], optimum: QuadraticOptimum, random: Random): void {
  const scale = scaleOf(problem, [...optimum.x, ...point]);
  checkFeasible(problem, optimum.x, scale);
  checkStationary(problem, optimum.x, scale);
  assert.ok(Math.abs(objective(problem, optimum.x) - optimum.fun) <= SLACK * scale * scale, `seed ${SEED} objective is that of x`);
  Array.from({ length: SAMPLED_POINTS }).forEach(() => {
    const share = random();
    const between = optimum.x.map((value, at) => value + share * ((point[at] ?? 0) - value));
    assert.ok(optimum.fun <= objective(problem, between) + SLACK * scale * scale, `seed ${SEED} a feasible point does better`);
  });
}

describe(`QUADPROG over generated programs (seed ${SEED})`, () => {
  it("stays feasible, meets the KKT conditions, and beats feasible points", () =>
    forTrials(SEED, TRIALS, (random) => {
      const { problem, point } = generatedProblem(random);
      const optimum = solveQuadraticProgram(problem);
      assert.ok(!isSpreadsheetErrorValue(optimum), `seed ${SEED} solved: ${isSpreadsheetErrorValue(optimum) ? optimum.code : "ok"} ${JSON.stringify(problem)}`);
      checkOptimal(problem, point, optimum, random);
    }));

  it("answers a box-only program with Q = BᵀB as LSQ.LINEAR answers ½‖B·x − t‖²", () =>
    forTrials(SEED, TRIALS, (random) => {
      const n = 1 + Math.floor(random() * 5);
      const b = drawn(random, n + Math.floor(random() * 3), n);
      const t = b.map(() => small(random));
      const lower = Array.from({ length: n }, () => (random() < 0.3 ? -Infinity : small(random)));
      const upper = lower.map((low) => (random() < 0.3 ? Infinity : Math.max(low, 0) + 1 + Math.floor(random() * 3)));
      const q = transposed(b, n).map((row) => transposed(b, n).map((other) => dot(row, other)));
      const c = transposed(b, n).map((column) => -dot(column, t));
      const optimum = solveQuadraticProgram(spec(q, c, lower, upper));
      const fit = boundedLeastSquares(b, t, lower, upper);
      assert.ok(!isSpreadsheetErrorValue(optimum) && !isSpreadsheetErrorValue(fit), `seed ${SEED} solved`);
      const expected = (fit.residualNorm ** 2 - dot(t, t)) / 2;
      assert.ok(Math.abs(optimum.fun - expected) <= SLACK * scaleOf(spec(q, c, lower, upper), fit.x) ** 2, `seed ${SEED} ${optimum.fun} vs ${expected}`);
    }));
});
