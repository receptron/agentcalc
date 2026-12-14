// NNLS and LSQ.LINEAR, which Excel and Google Sheets do not have. Checked against scipy 1.18.1 (fixtures/
// bounded-least-squares-reference.json, from tests/tools/generate_bounded_least_squares_reference.py): the residual norm
// always, x where A has full column rank (the minimiser is unique there). Then the argument rules both ways, and
// generated properties, which print their seed; rerun one with BOUNDED_LSQ_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { boundedLeastSquares, type BoundedFit } from "../../src/engine/functions/bounded-least-squares-math.ts";
import { residualChangeSign } from "../../src/engine/functions/dyadic-sum-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// scipy's bvls and nnls stop at their own rounding; relative to max(1, |value|).
const PINNED = 1e-9;
const SEED = Number(process.env["BOUNDED_LSQ_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
// How far a generated optimum may leave its box, break a gradient condition, or lose to a sampled point.
const SLACK = 1e-9;
const SAMPLED_POINTS = 30;
// Far above the linear solve's time on a loaded machine, far below the cubic one it replaced, which took minutes.
const LINEAR_TIME_BUDGET_MS = 10_000;

interface ReferenceCase {
  label: string;
  formula: string;
  x: number[];
  residual: number;
  unique: boolean;
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "residual") === "number" &&
  isNumbers(Reflect.get(value, "x")) &&
  typeof Reflect.get(value, "unique") === "boolean";

const cases = referenceCases("bounded-least-squares-reference.json", isReferenceCase);
const spilled = (formula: string): CellValue[] => spilledBeside(formula, [[""]]).flat();
const near = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= PINNED * Math.max(1, Math.abs(expected));

function checkReference(each: ReferenceCase): void {
  const answer = spilled(each.formula);
  assert.equal(answer.length, each.x.length + 1);
  assert.ok(near(answer[each.x.length], each.residual), `residual ${String(answer[each.x.length])} vs ${each.residual}`);
  if (!each.unique) return;
  each.x.forEach((value, at) => assert.ok(near(answer[at], value), `x${at}: ${String(answer[at])} vs ${value}`));
}

describe("NNLS and LSQ.LINEAR against scipy 1.18.1", () => {
  cases.forEach((each) => {
    it(each.label, () => checkReference(each));
  });
  it("holds unique and rank-deficient cases of each function", () => {
    ["=NNLS", "=LSQ.LINEAR"].forEach((name) => {
      const ofName = cases.filter((each) => each.formula.startsWith(`${name}(`));
      assert.ok(ofName.some((each) => each.unique) && ofName.some((each) => !each.unique), name);
    });
  });
});

describe("NNLS and LSQ.LINEAR's arguments", () => {
  it("read blank cells as 0, b as a row or a column, and one bound for every x", () => {
    assert.deepEqual(spilled("=NNLS({2,0;0,3}, {4,9})"), [2, 3, 0]);
    assert.deepEqual(spilled("=LSQ.LINEAR({2,0;0,3}, {4;9}, 0, 1)"), [1, 1, Math.hypot(2, 6)]);
    assert.deepEqual(spilled('=LSQ.LINEAR({2,0;0,3}, {4;9}, , {"inf",1})'), [2, 1, 6]);
  });

  it("read a referenced blank bound cell as no bound, not as 0", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR(1, -2, A1)"), [-2, 0]);
    assert.deepEqual(spilled("=LSQ.LINEAR(1, 2, , A1)"), [2, 0]);
    assert.deepEqual(spilledBeside("=LSQ.LINEAR({1,0;0,1}, {-2;-3}, A1:A2)", [[""], [""]]).flat(), [-2, -3, 0]);
    // TAKE passes a blank on; TRANSPOSE answers 0 for a blank cell, as Excel's does, so that bound is 0.
    assert.deepEqual(spilledBeside("=LSQ.LINEAR(1, -1, TAKE(A1:A2, 1))", [[""], [""]]).flat(), [-1, 0]);
    assert.deepEqual(spilledBeside("=LSQ.LINEAR(1, -1, TRANSPOSE(A1:A1))", [[""], [""]]).flat(), [0, 1]);
  });

  it("answer #VALUE! when sizes disagree or a cell is text, and an error cell's own error", () => {
    assert.equal(formulaValue("=NNLS({1,2;3,4}, {1;2;3})"), VALUE_ERROR.code);
    assert.equal(formulaValue('=NNLS({1,"a";3,4}, {1;2})'), VALUE_ERROR.code);
    assert.equal(formulaValue("=LSQ.LINEAR({1,2;3,4}, {1;2}, {0,0,0})"), VALUE_ERROR.code);
    assert.equal(formulaValue("=LSQ.LINEAR({1,1,1,1}, 1, {1,2;3,4})"), VALUE_ERROR.code);
    assert.deepEqual(
      spilledBeside("=NNLS(A1:B2, C1:C2)", [
        [1, 2, 1],
        [3, 4, "=NA()"],
      ]).flat(),
      ["#N/A"],
    );
  });
});

describe("NNLS and LSQ.LINEAR under rounding", () => {
  it("solve a column of tiny scale as any other, as scipy's nnls does", () => {
    // Its gradient, 1E-16, is below a tolerance taken from the unscaled columns, so the solver must not use one. The
    // residual is not quite 0: the double nearest 1E-16 times 1E16 is not exactly 1.
    ["=NNLS({1,0;0,1E-16}, {0;1})", "=LSQ.LINEAR({1,0;0,1E-16}, {0;1}, 0)"].forEach((formula) => {
      const [x1, x2, residual] = spilled(formula);
      assert.ok(x1 === 0 && x2 === 1e16 && near(residual, 0), `${formula}: ${String(x1)} ${String(x2)} ${String(residual)}`);
    });
  });

  it("take the free solution itself when it lies in the box, not a step that rounds to it", () => {
    // From -1E20, the share of the way to the upper bound -1 rounds to 1, and -1E20 + (2 + 1E20) cancels to 0.
    assert.deepEqual(spilled("=LSQ.LINEAR(1, 2, -1E20, -1)"), [-1, 3]);
    assert.deepEqual(spilled("=LSQ.LINEAR(1, 2, -1E20, 10)"), [2, 0]);
  });

  it("free a variable whose gradient is small only because b is small", () => {
    const [x, residual] = spilled("=NNLS(1E-30, 1E-16)");
    assert.ok(near(x ?? 0, 1e14) && near(residual, 0), `${String(x)} ${String(residual)}`);
    // The residual left is the rounding of x, a share of b near ε.
    const fit = boundedLeastSquares([[1e20]], [1e-16], [0], [Infinity]);
    assert.ok(!isSpreadsheetErrorValue(fit) && fit.x[0] === 1e-36 && fit.residualNorm <= Number.EPSILON * 1e-16, JSON.stringify(fit));
  });

  it("solve columns near the top of the number range, and answer #NUM! when the residual itself leaves it", () => {
    const [x, residual] = spilled("=NNLS({1E308;1E308;1E308;1E308}, {1;1;1;1})");
    assert.ok(x === 1e-308 && Number(residual) < PINNED, `${String(x)} ${String(residual)}`);
    // x = 2 makes b − A·x = −3.7E308, past the largest number.
    assert.equal(boundedLeastSquares([[1e308]], [-1.7e308], [2], [3]), NUM_ERROR);
    // A·x = 2E308 passes it, but b − A·x = −3E307 does not.
    const past = boundedLeastSquares([[1e308]], [1.7e308], [2], [3]);
    assert.ok(!isSpreadsheetErrorValue(past) && Math.abs(past.residualNorm / 3e307 - 1) < 1e-15, JSON.stringify(past));
    // The answer x1 = -2.5 makes a₁·x₁ = -2.5·2^1023, past the largest number; the residual is not.
    const top = 2 ** 1023;
    const bound = boundedLeastSquares([[top, 1.99 * top]], [0], [-2.5, 1.9], [Infinity, 1.95]);
    assert.ok(!isSpreadsheetErrorValue(bound), JSON.stringify(bound));
    assert.deepEqual(bound.x, [-2.5, 1.9]);
    assert.ok(Math.abs(bound.residualNorm / ((1.99 * 1.9 - 2.5) * top) - 1) < 1e-15, String(bound.residualNorm));
    // The bounds ±3 do not bind: x = 1 is the answer, and A·x stays in range.
    assert.deepEqual(boundedLeastSquares([[1e308]], [1e308], [-3], [3]), { x: [1], residualNorm: 0 });
  });
});

describe("NNLS and LSQ.LINEAR near the ends of the number range", () => {
  it("keep the noise threshold finite for entries near the top of the number range", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR(1, 1E308, 8E307)"), [1e308, 0]);
  });

  it("scale the largest double's column by a power of two that exists", () => {
    const [x, residual] = spilled("=LSQ.LINEAR(1.7976931348623157E308, 1)");
    assert.ok(near(x ?? 0, 1 / 1.7976931348623157e308) && typeof residual === "number" && residual < PINNED, `${String(x)} ${String(residual)}`);
  });

  it("report the residual of the x answered, even when unscaling rounds an entry of x away", () => {
    const [x1, x2, residual] = spilled("=NNLS({1E308,1}, 1E-20)");
    assert.equal(residual, Math.abs(1e-20 - 1e308 * Number(x1) - Number(x2)));
  });

  it("start from 0, not from a distant bound whose digits would cancel the answer", () => {
    const [x1, x2, residual] = spilled("=LSQ.LINEAR({1,1}, 1, -1E20)");
    assert.ok(near(x1 ?? 0, 0.5) && near(x2 ?? 0, 0.5) && Number(residual) < PINNED, `${String(x1)} ${String(x2)} ${String(residual)}`);
  });

  it("keep a direction the SVD holds to numpy lstsq's cut-off", () => {
    const [x1, x2, residual] = spilled("=NNLS({1,-1;0,2E-15}, {0;1})");
    assert.ok(near(x1 ?? 0, 5e14) && near(x2 ?? 0, 5e14) && near(residual, 0), `${String(x1)} ${String(x2)} ${String(residual)}`);
  });

  it("solve a b near the top of the number range, and a bound near the bottom, in the caller's units", () => {
    const [x, beyond] = spilled("=LSQ.LINEAR({2;2}, {1.4E308;1.4E308}, 0, 8E307)");
    assert.ok(near(x ?? 0, 7e307) && Number(beyond) < 1.4e308 * PINNED, `${String(x)} ${String(beyond)}`);
    assert.deepEqual(spilled("=LSQ.LINEAR(1E-200, 0, 1E-200, 1)"), [1e-200, 0]);
  });
});

describe("NNLS and LSQ.LINEAR where terms cancel or scales differ", () => {
  it("keep a coupling the SVD's rotations would round away", () => {
    const [x1, x2, residual] = spilled("=NNLS({1,0;-1E-16,1}, {1E16;0})");
    assert.ok(x1 === 1e16 && x2 === 1 && near(residual, 0), `${String(x1)} ${String(x2)} ${String(residual)}`);
  });

  it("sum a residual whose terms cancel without losing the small one", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR({1,1,-1}, 1, {1E20,0,1E20})"), [1e20, 1, 1e20, 0]);
  });

  it("free a bound whose gradient would overflow or underflow in the caller's units", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR(1E200, 2E200, 1, 3)"), [2, 0]);
    assert.deepEqual(spilled("=LSQ.LINEAR(1E-200, 2E-200, 1, 3)"), [2, 0]);
  });

  it("free a bound whose gradient is small beside terms that cancel", () => {
    // At x = (1E20, 1, 1E20) the gradient on the middle variable is exactly −1, under terms of 1E20.
    assert.deepEqual(spilled("=LSQ.LINEAR({1,1,-1}, 2, {1E20,1,1E20})"), [1e20, 2, 1e20, 0]);
  });

  it("answer the same equations the same in any row order", () => {
    assert.deepEqual(spilled("=NNLS({0,1;1,0}, {1E20;1})"), [1, 1e20, 0]);
    assert.deepEqual(spilled("=NNLS({1,0;0,1}, {1;1E20})"), [1, 1e20, 0]);
  });

  it("keep a component of b far below its largest", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR({1E200,0;0,1E-200}, {1E200;1E-200})"), [1, 1, 0]);
  });
});

describe("NNLS and LSQ.LINEAR on large systems and at bounds", () => {
  it("solve a row too wide to spread into one call", () => {
    const columns = 150_000;
    const bounds = (value: number): number[] => Array.from({ length: columns }, () => value);
    const fit = boundedLeastSquares([bounds(1)], [-1], bounds(0), bounds(Infinity));
    assert.ok(!isSpreadsheetErrorValue(fit) && fit.x.every((value) => value === 0) && fit.residualNorm === 1);
  });

  // The SVD's cost grew with the cube of the rows: this case once took minutes.
  it("solve many rows of a rank-deficient system in time linear in the rows", () => {
    const rows = 2_000;
    const started_ms = performance.now();
    const fit = boundedLeastSquares(
      Array.from({ length: rows }, () => [1, 1]),
      Array.from({ length: rows }, () => 1),
      [0, 0],
      [Infinity, Infinity],
    );
    assert.ok(!isSpreadsheetErrorValue(fit) && near((fit.x[0] ?? 0) + (fit.x[1] ?? 0), 1), JSON.stringify(fit));
    // A timeout cannot fire while the solver holds the event loop, so the time is asserted after it returns.
    assert.ok(performance.now() - started_ms < LINEAR_TIME_BUDGET_MS);
  });

  it("solve a column too long to spread into one call", () => {
    const rows = 150_000;
    const fit = boundedLeastSquares(
      Array.from({ length: rows }, () => [1]),
      Array.from({ length: rows }, () => 1),
      [0],
      [Infinity],
    );
    assert.ok(!isSpreadsheetErrorValue(fit) && near(fit.x[0], 1), JSON.stringify(fit));
  });

  it("answer a variable that meets its bound exactly on the bound", () => {
    // The free solution 2.2 / 0.9 lies past 1; a step that reaches 1 must answer 1, not a value a rounding off it.
    assert.deepEqual(spilled("=LSQ.LINEAR({0.9}, {2.2}, -1, 1)"), [1, 2.2 - 0.9]);
  });

  it("answer #NUM! when a lower bound is not below its upper, as scipy refuses it", () => {
    assert.equal(formulaValue("=LSQ.LINEAR({1,2;3,4}, {1;2}, {0,1}, {0,2})"), NUM_ERROR.code);
    assert.equal(formulaValue("=LSQ.LINEAR({1,2;3,4}, {1;2}, 2, 1)"), NUM_ERROR.code);
  });
});

/** A generated system: m×n A and b from small numbers, and a box with some sides open. */
function generatedProblem(random: Random): { a: number[][]; b: number[]; lower: number[]; upper: number[] } {
  const [rows, columns] = [1 + Math.floor(random() * 7), 1 + Math.floor(random() * 5)];
  const value = (): number => Math.round((random() * 20 - 10) * 10) / 10;
  const lower = Array.from({ length: columns }, () => (random() < 0.3 ? -Infinity : Math.floor(random() * 4) - 2));
  const upper = lower.map((low) => (random() < 0.3 ? Infinity : (Number.isFinite(low) ? low : -2) + 1 + Math.floor(random() * 3)));
  return { a: Array.from({ length: rows }, () => Array.from({ length: columns }, value)), b: Array.from({ length: rows }, value), lower, upper };
}

/** ½‖A·x − b‖² and its gradient Aᵀ(A·x − b). */
function objective(a: number[][], b: number[], x: number[]): { value: number; gradient: number[] } {
  const residual = a.map((row, at) => row.reduce((sum, entry, column) => sum + entry * (x[column] ?? 0), 0) - (b[at] ?? 0));
  const gradient = x.map((_, column) => a.reduce((sum, row, at) => sum + (row[column] ?? 0) * (residual[at] ?? 0), 0));
  return { value: residual.reduce((sum, r) => sum + r * r, 0) / 2, gradient };
}

function checkOptimal(problem: ReturnType<typeof generatedProblem>, fit: BoundedFit, random: Random): void {
  const { a, b, lower, upper } = problem;
  const scale = Math.max(1, ...a.flat().map(Math.abs), ...b.map(Math.abs)) ** 2 * Math.max(a.length, lower.length);
  fit.x.forEach((x, at) => assert.ok(x >= (lower[at] ?? -Infinity) && x <= (upper[at] ?? Infinity), `seed ${SEED} x${at} in box`));
  const { value, gradient } = objective(a, b, fit.x);
  const reported = fit.residualNorm ** 2 / 2;
  assert.ok(Math.abs(reported - value) <= SLACK * scale, `seed ${SEED} residual ${fit.residualNorm} is not that of x`);
  gradient.forEach((g, at) => {
    const [x, low, high] = [fit.x[at] ?? 0, lower[at] ?? -Infinity, upper[at] ?? Infinity];
    if (x > low) assert.ok(g <= SLACK * scale, `seed ${SEED} gradient ${g} at x${at} above its lower bound`);
    if (x < high) assert.ok(g >= -SLACK * scale, `seed ${SEED} gradient ${g} at x${at} below its upper bound`);
  });
  Array.from({ length: SAMPLED_POINTS }).forEach(() => {
    const point = lower.map((low, at) => sampledWithin(random, low, upper[at] ?? Infinity, fit.x[at] ?? 0));
    assert.ok(value <= objective(a, b, point).value + SLACK * scale, `seed ${SEED} a sampled point does better`);
  });
}

/** A point of [low, high] near `around`, for a box side that may be open. */
function sampledWithin(random: Random, low: number, high: number, around: number): number {
  const spread = 4;
  const raw = around + (random() * 2 - 1) * spread;
  return Math.min(high, Math.max(low, raw));
}

describe("NNLS and LSQ.LINEAR where one problem spans many orders of magnitude", () => {
  it("refine a free solution against the whole residual, not the rounded target with the held variables taken out", () => {
    // b − A·x_held rounds 1E16 + 1 to 1E16; the exact answer is (1E16, 1, 1).
    assert.deepEqual(spilled("=LSQ.LINEAR({1,-1,1;1,0,0;0,1,0}, {1E16;1E16;1}, {0,1,0})"), [1e16, 1, 1, 0]);
  });

  it("free a bound whose gradient is exact, however large the terms that cancel", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR({1,1,-1;1,0,0;0,0,1}, {2;1E40;1E40}, {1E40,1,1E40})"), [1e40, 2, 1e40, 0]);
  });

  it("report the residual that remains when the optimum is not representable", () => {
    // 1E30 + 1 is not a double, so no x in the box does better than residual 1; a plain or singly compensated sum says 0.
    assert.deepEqual(spilled("=LSQ.LINEAR({1,1,-1,-1}, 1, {1E60,1E30,1E30,1E60})"), [1e60, 1e30, 1e30, 1e60, 1]);
  });

  it("refine until the residual stops falling, leaving no spurious coefficient", () => {
    assert.deepEqual(spilled("=NNLS({1,0;2,1}, {1E40;2E40})"), [1e40, 0, 0]);
    assert.deepEqual(spilled("=NNLS({1,0;2,1E-40}, {1;2})"), [1, 0, 0]);
  });

  it("keep a target entry far below an unrelated large one", () => {
    assert.deepEqual(spilled("=NNLS({1E-200;0}, {1E-200;1E200})"), [1, 1e200]);
  });

  it("sum a residual whose partial sums would pass the largest number", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR({-1,1,1}, 1E308, 9E307)"), [9e307, 1e308, 9e307, 0]);
  });

  it("free a bound whose gain is hidden under a large unrelated residual", () => {
    // Freeing x1 takes ‖r‖² from 1E18 + 1 to 1E18, the same double: the change is judged exactly.
    assert.deepEqual(spilled("=NNLS({0,1;1,0;0,0}, {1E16;1;1E9})"), [1, 1e16, 1e9]);
  });

  it("keep the gradient of a small residual entry beside a large one", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR({1E100;0}, {2E-100;1E300}, 1E-200, 1)"), [2e-200, 1e300]);
  });

  it("report a residual near the smallest number, not 0", () => {
    const [, , , residual] = spilled("=LSQ.LINEAR({1,-1,1E-159}, 0, {9E307,9E307,1E-159})");
    assert.ok(typeof residual === "number" && residual > 0 && residual < 1e-300, String(residual));
  });
});

describe("NNLS and LSQ.LINEAR's search", () => {
  it("does not cycle where rounding alone makes a move look inward", () => {
    // An exact fit is x = (0, 5/3, 0, 4/3, 7/3); the search once freed variables 1 and 3 by turns until its budget ran out.
    const [x1, x2, x3, x4, x5, residual] = spilledBeside("=NNLS({0,-1,0,2,0;0,2,-1,0,-1;2,0,2,1,-1;-1,-1,0,-2,1}, {1;1;-1;-2})", [
      [""],
      [""],
      [""],
      [""],
      [""],
      [""],
    ]).flat();
    [x1, x2, x3, x4, x5].forEach((value, at) => assert.ok(near(value, [0, 5 / 3, 0, 4 / 3, 7 / 3][at] ?? Number.NaN), `x${at + 1} ${String(value)}`));
    assert.ok(near(residual, 0), String(residual));
  });

  it("frees a bound whose gain the rounded residuals hide", () => {
    // From x = 1 to 2 both residuals round to 1E20; the search once refused the move.
    assert.deepEqual(spilled("=LSQ.LINEAR(1, 1E20, 1, 2)"), [2, 1e20]);
    assert.ok(near(spilled("=LSQ.LINEAR({1;1E-10}, {0;1E10}, 0.1)")[0], 1));
  });

  it("lets a variable in whose gradient terms pass the largest number but cancel", () => {
    // The gradient 1.9·1.3E308 − 1.9·1E308 is finite; worked term by term it was NaN, and x stayed on its bound.
    const [x] = spilled("=LSQ.LINEAR({1.9;1.9}, {1.3E308;-1E308}, 1)");
    assert.ok(typeof x === "number" && Math.abs(x / 7.894736842105263e306 - 1) < 1e-14, String(x));
  });

  it("keeps a target entry beside a far larger one, whichever row comes first", () => {
    ["=NNLS({0;1}, {1E20;1})", "=NNLS({1;0}, {1;1E20})"].forEach((formula) => assert.deepEqual(spilled(formula), [1, 1e20], formula));
  });

  it("frees a bound whose step, or its effect on the residual, lies past either end of the number range", () => {
    // A·d = 1E-220 beside a residual of 1E150 once shifted to 0; A·d = 1.92E308 once overflowed to #NUM!.
    assert.deepEqual(spilled("=LSQ.LINEAR(1E-120, 1E150, 1E-100, 2E-100)").slice(0, 1), [2e-100]);
    const [x] = spilled("=LSQ.LINEAR({2;1}, {1.6E308;1.6E308}, 1)");
    assert.ok(typeof x === "number" && Math.abs(x / 9.6e307 - 1) < 1e-14, String(x));
  });
});

describe("NNLS and LSQ.LINEAR's search budget", () => {
  it("does not spend its budget on variables set aside, however often a move elsewhere clears them", () => {
    // The first 60 variables point inward, but each move rounds back to where it was; the next 60 move each time.
    const ones = (count: number, value: number): number[] => Array.from({ length: count }, () => value);
    const a = [
      [...ones(60, 1), ...ones(60, 0), -1.00000000001],
      [...ones(60, 0), ...ones(60, 1), 0],
    ];
    const [b, lower, upper] = [
      [59999999, 60.000000000008],
      [...ones(60, 1e6), ...ones(60, 1), 1],
      [...ones(60, 2e6), ...ones(60, 1.0000000000001), 2],
    ];
    const fit = boundedLeastSquares(a, b, lower, upper);
    assert.ok(!isSpreadsheetErrorValue(fit) && fit.residualNorm < 1e-9, String(isSpreadsheetErrorValue(fit) ? fit.code : fit.residualNorm));
    // A last variable whose least squares passes the largest number makes the search start from the bounds, so the
    // 60 moves each clear the 60 variables set aside before them.
    const cornered = boundedLeastSquares([...a.map((row) => [...row, 0]), [...ones(121, 0), 1e-300]], [...b, 1e10], [...lower, 0], [...upper, 1]);
    assert.ok(!isSpreadsheetErrorValue(cornered), "the search ends within its budget");
    assert.deepEqual(cornered.x, [...fit.x, 1]);
  });

  it("steps to a bound across a gap past the largest number", () => {
    // x1 moves from about 1.2E308 toward -1.6E308 and meets its bound -9E307 three quarters of the way.
    const [x1, x2, residual] = spilled("=LSQ.LINEAR({0.5,2;0,1}, {6E307;7E307}, {-9E307,1})");
    assert.equal(x1, -9e307);
    assert.ok(near(Number(x2) / 5.6e307, 1) && near(Number(residual) / 1.565247584249853e307, 1), `${String(x2)} ${String(residual)}`);
  });

  it("answers the optimum where freeing the bounds one at a time would step past the largest number", () => {
    // From x2 = x3 = 1, the trial solution passes the largest number; the clipped start is the optimum itself.
    assert.deepEqual(spilled('=LSQ.LINEAR({0.1,-4,4;0,1,1;0,1,-1}, {0;1E307;0}, {"-inf",1,1})'), [0, 5e306, 5e306, 0]);
  });

  it("keeps a target entry when the rows tie on their largest entry", () => {
    assert.deepEqual(spilled("=NNLS({0,1;1,0;0,1}, {1E20;1;0})").slice(0, 1), [1]);
  });

  it("frees a bound whose move carries a rounding step of a large free variable along", () => {
    // Freeing x2 lowers ‖r‖² by about 2·119·5E32, but x1 ≈ 5E32 moves one place too, past the rounded test's bound.
    const formula = '=LSQ.LINEAR({1,1,-1;1,0,0;0,0,1}, {1E33;0;0}, {"-inf",1,72057594037928000}, {"inf",120,"inf"})';
    assert.equal(spilled(formula)[1], 120);
  });
});

describe("NNLS and LSQ.LINEAR's axis moves and start", () => {
  it("moves a variable alone when re-solving the free ones would undo its gain", () => {
    // x2's box is 4E-32 wide; re-solving x1 moves it a last place, which costs more than x2 gains.
    const formula = '=LSQ.LINEAR({9,1,1;1,0,1}, {1;-50}, {"-inf",1E-32,5.55111512312578E-17}, {"inf",5E-32,"inf"})';
    assert.equal(spilled(formula)[1], 5e-32);
    const cancelling = "=NNLS({1,-1,2,-2,0;0,1E-10,0,0,0;0,0,1,0,-1;0,0,0,1,-1;0,0,0,0,1}, {1;1;1E-7;1E-7;-2E-7})";
    assert.deepEqual(spilled(cancelling).slice(2), [1e-7, 1e-7, 0, 2e-7]);
  });

  it("moves a variable alone when the free variables' minimum-norm solution leads it out of the box", () => {
    assert.deepEqual(spilled("=LSQ.LINEAR({1,-1,1}, 5, {1E20,0,1})"), [1e20, 1e20, 5, 0]);
  });

  it("starts from the clipped least squares, as scipy's bvls does, not freeing each bound in turn", () => {
    // Freed one at a time from their lower bounds, these variables take more moves than the budget allows.
    const d = [0, 1, 2, 2, 8, 8, 32, 32, 128, 128, 512, 512];
    const entry = (row: number, column: number): number => {
      const scale = d[row] ?? 0;
      if (row === 0) return column < 2 ? 1 : 16 * 32 ** (Math.floor(column / 2) - 1);
      if (row === column) return scale;
      if (Math.floor(column / 2) <= Math.floor(row / 2)) return 0;
      return column % 2 === 0 ? 2 * scale : -2 * scale;
    };
    const a = d.map((_, row) => d.map((__, column) => entry(row, column)));
    const b = d.map((value) => 5 * value);
    const [lower, upper] = [d.map((_, at) => (at === 0 ? -Infinity : 2)), d.map((_, at) => (at === 0 ? Infinity : 4))];
    const optimum = [-138547332, ...d.slice(1).map(() => 4)];
    const fit = boundedLeastSquares(a, b, lower, upper);
    assert.ok(!isSpreadsheetErrorValue(fit), "the search ends within its budget");
    assert.deepEqual(fit.x, optimum);
    // A last variable whose clipped least squares puts the others back on their lower bounds: picking the steepest
    // bound in the caller's units, scipy's choice, still frees the large columns first.
    const extended = [...a.map((row, at) => [...row, b[at] ?? 0]), [...d.map(() => 0), 1]];
    const cornered = boundedLeastSquares(extended, [...b, 1], [...lower, -Infinity], [...upper, 0]);
    assert.ok(!isSpreadsheetErrorValue(cornered), "the search ends within its budget");
    assert.deepEqual(cornered.x, [...optimum, 0]);
  });
});

describe("NNLS and LSQ.LINEAR's stopping tests", () => {
  it("frees a bound whose gradient is far past rounding, however many zero rows the system has", () => {
    const zeros = 99_998;
    const a = [[1, 0], [1, -2], ...Array.from({ length: zeros }, () => [0, 0])];
    const b = [1 - 2 ** 35, 1 + 2 ** 35, ...Array.from({ length: zeros }, () => 0)];
    const fit = boundedLeastSquares(a, b, [0, 0], [Infinity, Infinity]);
    assert.ok(!isSpreadsheetErrorValue(fit));
    // The exact optimum is [1, 0]; b's entries near 2^35 put rounding of the residual at about 1e-5.
    const backwardErrorAllowance = 3e-5;
    assert.ok(Math.abs((fit.x[0] ?? 0) - 1) < backwardErrorAllowance && fit.x[1] === 0, JSON.stringify(fit.x));
  });

  it("leaves no free variable whose own axis still lowers the residual after an axis move", () => {
    const a = [
      [1e-16, 0, 0],
      [1, -1, -1],
      [0, -1e-8, 1],
    ];
    const b = [1, 0, -1e-8];
    const fit = boundedLeastSquares(a, b, [0, 0, 0], [3, 3, 3]);
    assert.ok(!isSpreadsheetErrorValue(fit));
    const nudge = 5e-9;
    fit.x.forEach((value, column) =>
      [nudge, -nudge].forEach((delta) => {
        const moved = fit.x.with(column, Math.min(3, Math.max(0, value + delta)));
        assert.notEqual(residualChangeSign(a, b, fit.x, moved), -1, `x${column} ${delta}: ${JSON.stringify(fit.x)}`);
      }),
    );
  });

  it("answers the point reached, not #NUM!, when free-variable moves near the rank cut-off reach their cap", () => {
    const a = [
      [1e-16, 0, 0],
      [1, -1, -1],
      [0, -1e-8, 0.5],
    ];
    const b = [1, 0, -1e-8];
    [
      [0, Infinity],
      [0, 3],
    ].forEach(([low, high]) => {
      const lower = [low ?? 0, low ?? 0, low ?? 0];
      const upper = [high ?? 0, high ?? 0, high ?? 0];
      const fit = boundedLeastSquares(a, b, lower, upper);
      assert.ok(!isSpreadsheetErrorValue(fit), `${high}: ${JSON.stringify(fit)}`);
      assert.ok(
        fit.x.every((value, column) => value >= (lower[column] ?? 0) && value <= (upper[column] ?? 0)),
        JSON.stringify(fit.x),
      );
      // No worse than the first free solve, whose residual is 1 up to rounding: the cut-off drops the 1E-16 row.
      const firstSolveResidual = 1 + 1e-12;
      assert.ok(fit.residualNorm <= firstSolveResidual, String(fit.residualNorm));
    });
  });
});

describe("NNLS and LSQ.LINEAR near an optimum the rounding of x hides", () => {
  it("stops at an optimum of 0 instead of creeping toward it until the budget runs out", () => {
    const a = [
      [1, -2, 0],
      [3, 1, -1],
      [0, -1, 0],
      [0, 1, 0],
    ];
    const b = [0, 0, -1, -1];
    const tiny = 1e-14;
    [
      [0, Infinity],
      [0, 1],
      [-Infinity, Infinity],
    ].forEach(([low, high]) => {
      const fit = boundedLeastSquares(a, b, [low ?? 0, low ?? 0, low ?? 0], [high ?? 0, high ?? 0, high ?? 0]);
      assert.ok(!isSpreadsheetErrorValue(fit), JSON.stringify(fit));
      assert.ok(
        fit.x.every((value) => Math.abs(value) < tiny),
        JSON.stringify(fit.x),
      );
    });
  });

  it("does not chase a free variable's gradient that only x's own rounding leaves, where the residual can reach 0", () => {
    const a = [
      [9.4, 1.1, -0.8, 4.7, 3.3],
      [-6.5, -9, -5.1, 5, 9.5],
    ];
    const fit = boundedLeastSquares(a, [-9.9, -8.8], [-1, 1, 0, -Infinity, 0], [0, Infinity, 2, 0, 2]);
    assert.ok(!isSpreadsheetErrorValue(fit), JSON.stringify(fit));
    const residualTolerance = 1e-12;
    assert.ok(fit.residualNorm < residualTolerance, String(fit.residualNorm));
  });
});

describe("NNLS and LSQ.LINEAR on wide systems", () => {
  it("meets the optimum on a wide, rank-deficient system whose rows cancel almost exactly", () => {
    const width = 16_384;
    const row = Array.from({ length: width }, () => 1);
    const fit = boundedLeastSquares(
      [row, row],
      [8_796_093_022_209, -8_796_093_022_207],
      row.map(() => 0),
      row.map(() => Infinity),
    );
    assert.ok(!isSpreadsheetErrorValue(fit));
    // Any x ≥ 0 summing to 1 is optimal; scipy 1.18.1 nnls sums to 1.0000447.
    const total = fit.x.reduce((sum, value) => sum + value, 0);
    const sumTolerance = 1e-4;
    assert.ok(Math.abs(total - 1) < sumTolerance, String(total));
  });

  it("answers #NUM!, not an unfinished x, on an input built as a worst case for the search", () => {
    // The system above with its columns in units of 32^k: scipy's bvls stops unconverged on it.
    const d = [1, 2, 2, 8, 8, 32, 32, 128, 128, 512, 512];
    const unit = (at: number): number => 32 ** Math.ceil(at / 2);
    const entry = (row: number, column: number): number => {
      const scale = d[row] ?? 0;
      if (row === column) return scale / unit(column);
      if (Math.ceil(row / 2) >= Math.ceil(column / 2)) return 0;
      return (column % 2 === 1 ? 2 * scale : -2 * scale) / unit(column);
    };
    const a = [...d.map((value, row) => [...d.map((_, column) => entry(row, column)), 5 * value]), [...d.map(() => 0), 1]];
    const bound = (factor: number): number[] => d.map((_, at) => factor * unit(at));
    assert.equal(boundedLeastSquares(a, [...d.map((value) => 5 * value), 1], [...bound(2), -Infinity], [...bound(4), 0]), NUM_ERROR);
  });

  it("adds residual entries below the smallest number into a norm that is not", () => {
    assert.equal(spilled("=LSQ.LINEAR({1.5E-162;1.5E-162;1.5E-162;1.5E-162}, {0;0;0;0}, 1.5E-162)")[1], Number.MIN_VALUE);
  });

  it("sums products below the smallest number into a residual that is not", () => {
    const least = 2 ** -537;
    const fit = boundedLeastSquares([[least / 2, least / 2]], [Number.MIN_VALUE], [least, least], [Infinity, Infinity]);
    assert.deepEqual(fit, { x: [least, least], residualNorm: 0 });
    assert.equal(spilled("=LSQ.LINEAR({1E-162,1E-162,1E-162}, 0, 1E-162)")[3], Number.MIN_VALUE);
  });
});

describe(`NNLS and LSQ.LINEAR over generated systems (seed ${SEED})`, () => {
  it("stay in the box, meet the gradient conditions, and beat sampled points", () =>
    forTrials(SEED, TRIALS, (random) => {
      const problem = generatedProblem(random);
      const fit = boundedLeastSquares(problem.a, problem.b, problem.lower, problem.upper);
      assert.ok(!isSpreadsheetErrorValue(fit), `seed ${SEED} solved`);
      checkOptimal(problem, fit, random);
    }));

  it("answer NNLS as LSQ.LINEAR with the box 0..∞", () =>
    forTrials(SEED, TRIALS, (random) => {
      const { a, b } = generatedProblem(random);
      const literal = (rows: number[][]): string => `{${rows.map((row) => row.join(",")).join(";")}}`;
      const column = `{${b.join(";")}}`;
      assert.deepEqual(spilled(`=NNLS(${literal(a)}, ${column})`), spilled(`=LSQ.LINEAR(${literal(a)}, ${column}, 0)`), `seed ${SEED}`);
    }));
});
