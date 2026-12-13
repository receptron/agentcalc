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
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// scipy's bvls and nnls stop at their own rounding; relative to max(1, |value|).
const PINNED = 1e-9;
const SEED = Number(process.env["BOUNDED_LSQ_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
// How far a generated optimum may leave its box, break a gradient condition, or lose to a sampled point.
const SLACK = 1e-9;
const SAMPLED_POINTS = 30;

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
  cases.forEach((each) => it(each.label, () => checkReference(each)));
  it("holds unique and rank-deficient cases of both functions", () => {
    assert.ok(cases.some((each) => each.unique) && cases.some((each) => !each.unique));
    assert.ok(cases.some((each) => each.formula.startsWith("=NNLS")) && cases.some((each) => each.formula.startsWith("=LSQ.LINEAR")));
  });
});

describe("NNLS and LSQ.LINEAR's arguments", () => {
  it("read blank cells as 0, b as a row or a column, and one bound for every x", () => {
    assert.deepEqual(spilled("=NNLS({2,0;0,3}, {4,9})"), [2, 3, 0]);
    assert.deepEqual(spilled("=LSQ.LINEAR({2,0;0,3}, {4;9}, 0, 1)"), [1, 1, Math.hypot(2, 6)]);
    assert.deepEqual(spilled('=LSQ.LINEAR({2,0;0,3}, {4;9}, , {"inf",1})'), [2, 1, 6]);
  });

  it("answer #VALUE! when sizes disagree or a cell is text, and an error cell's own error", () => {
    assert.equal(formulaValue("=NNLS({1,2;3,4}, {1;2;3})"), VALUE_ERROR.code);
    assert.equal(formulaValue('=NNLS({1,"a";3,4}, {1;2})'), VALUE_ERROR.code);
    assert.equal(formulaValue("=LSQ.LINEAR({1,2;3,4}, {1;2}, {0,0,0})"), VALUE_ERROR.code);
    assert.deepEqual(
      spilledBeside("=NNLS(A1:B2, C1:C2)", [
        [1, 2, 1],
        [3, 4, "=NA()"],
      ]).flat(),
      ["#N/A"],
    );
  });

  it("solve a column of tiny scale as any other, as scipy's nnls does", () => {
    // Its gradient, 1E-16, is below a tolerance taken from the unscaled columns, so the solver must not use one.
    assert.deepEqual(spilled("=NNLS({1,0;0,1E-16}, {0;1})"), [0, 1e16, 0]);
    assert.deepEqual(spilled("=LSQ.LINEAR({1,0;0,1E-16}, {0;1}, 0)"), [0, 1e16, 0]);
  });

  it("stops a variable exactly on the bound it meets, which rounding would leave a hair inside", () => {
    // The free solution 2.2 / 0.9 lies past 1; the step toward it from -1 lands at 0.9999999999999999 unrounded.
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
