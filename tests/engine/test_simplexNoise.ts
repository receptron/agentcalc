// The simplex's error bounds, its row-by-row feasibility test, its scaling and its choice between two solves, both ways:
// what they accept and what they refuse.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isFeasibleEnd,
  isNoLooser,
  isNonNegative,
  isSureRay,
  meetsEveryRow,
  meetsEveryRowExactly,
  meetsRow,
  rowMiss,
  totalWithinSlack,
} from "../../src/engine/functions/simplex-feasibility-math.ts";
import { dividedRow, eliminatedRow, isBeyondNoise, SURE, sumNoise } from "../../src/engine/functions/simplex-noise-math.ts";
import { chosenResult, isSurelyHigher, type Attempt, type Judge } from "../../src/engine/functions/simplex-choice-math.ts";
import { programScaling, scaledProgram, unitExponent, unscaledResult } from "../../src/engine/functions/simplex-scaling-math.ts";
import { solveLinear, type LinearProgram, type LinearRow } from "../../src/engine/functions/simplex-math.ts";
import { solveLinearProgram } from "../../src/engine/functions/linear-program-math.ts";

const TOLERANCE = 1e-9;
const row = (coefficients: number[], op: LinearRow["op"], rhs: number): LinearRow => ({ coefficients, op, rhs });
const at = (x: number[], noise: number[] = []): { x: number[]; noise: number[] } => ({ x, noise });

describe("simplex error bounds", () => {
  const exact = (cells: number[]): { cells: number[]; noise: number[] } => ({ cells, noise: cells.map(() => 0) });

  it("keeps an exact row exact until it is divided or a nonzero multiple is subtracted", () => {
    const untouched = exact([0, 5, 7]);
    assert.equal(eliminatedRow(untouched, 0, exact([1, 2, 3])), untouched);
    assert.deepEqual(dividedRow(exact([2, 4, 0]), 0).cells, [1, 2, 0]);
    assert.ok((dividedRow(exact([3, 1, 0]), 0).noise[1] ?? 0) > 0);
    assert.equal(dividedRow(exact([3, 1, 0]), 0).noise[2], 0);
    const eliminated = eliminatedRow(exact([2, 1, 5]), 0, exact([1, 3, 1]));
    assert.deepEqual(eliminated.cells, [0, -5, 3]);
    assert.ok(eliminated.noise.slice(1).every((noise) => noise > 0));
    assert.deepEqual(eliminatedRow(exact([2, 1, 5]), 0, exact([1, 0, 1])).noise[1], 0);
  });

  it("leaves an underflowed result an error bound, so a duplicate row's remnant is not a pivot", () => {
    const divided = dividedRow(exact([3, Number.MIN_VALUE]), 0);
    assert.equal(divided.cells[1], 0);
    assert.ok((divided.noise[1] ?? 0) >= Number.MIN_VALUE);
    const remnant = eliminatedRow(exact([3, Number.MIN_VALUE]), 0, divided);
    assert.equal(remnant.cells[1], Number.MIN_VALUE);
    assert.ok(!isBeyondNoise(remnant.cells[1] ?? 0, remnant.noise[1] ?? 0));
  });

  it("keeps bounds finite for finite cells near the largest double", () => {
    const eliminated = eliminatedRow(exact([1, 1e308]), 0, exact([1, 1e308]));
    assert.ok(eliminated.noise.every(Number.isFinite), JSON.stringify(eliminated));
    assert.ok(Number.isFinite(sumNoise([1e308, -1e308], [0, 0])));
  });

  it("keeps a carried error at least the smallest double where underflow would erase it", () => {
    const tiny = Number.MIN_VALUE;
    const carried = dividedRow({ cells: [0, 4], noise: [tiny, 0] }, 1);
    assert.ok((carried.noise[0] ?? 0) >= tiny);
    const factor = eliminatedRow({ cells: [0, 0], noise: [tiny, 0] }, 0, { cells: [1, 0.25], noise: [0, 0] });
    assert.ok((factor.noise[1] ?? 0) >= tiny);
    const exact = dividedRow({ cells: [0, 4], noise: [0, 0] }, 1);
    assert.equal(exact.noise[0], 0);
  });

  it("carries the error of the cells, of the pivot and of the factor", () => {
    const base = eliminatedRow(exact([2, 1]), 0, { cells: [1, 3], noise: [0, 1e-16] }).noise[1] ?? 0;
    assert.ok((eliminatedRow({ cells: [2, 1], noise: [0, 1e-15] }, 0, { cells: [1, 3], noise: [0, 1e-16] }).noise[1] ?? 0) > base);
    assert.ok((eliminatedRow({ cells: [2, 1], noise: [1e-15, 0] }, 0, { cells: [1, 3], noise: [0, 1e-16] }).noise[1] ?? 0) > base);
    assert.ok((eliminatedRow(exact([20, 1]), 0, { cells: [1, 3], noise: [0, 1e-16] }).noise[1] ?? 0) > base);
    assert.equal(eliminatedRow({ cells: [0, 1], noise: [1e-15, 0] }, 0, exact([1, 4])).noise[1], 4e-15);
    assert.ok((dividedRow({ cells: [1e-3, 1], noise: [1e-18, 0] }, 0).noise[1] ?? 0) > (dividedRow({ cells: [1e-3, 1], noise: [0, 0] }, 0).noise[1] ?? 0));
    assert.ok(sumNoise([1, -1], [0, 0]) > 0);
    assert.equal(sumNoise([], []), 0);
    assert.equal(sumNoise([0, 0], [0, 0]), 0);
  });

  it("counts a value as surely above 0 only when normal and past SURE times its bound", () => {
    assert.ok(isBeyondNoise(1e-30, 0));
    assert.ok(isBeyondNoise(1e-12, 1e-14));
    assert.ok(!isBeyondNoise(1e-12, 1e-13));
    assert.ok(!isBeyondNoise(SURE * 1e-20, 1e-20));
    assert.ok(!isBeyondNoise(1e-310, 0));
    assert.ok(!isBeyondNoise(0, 0));
    assert.ok(!isBeyondNoise(-1, 0));
    assert.ok(!isBeyondNoise(Number.NaN, 0));
  });
});

describe("unitExponent, programScaling, scaledProgram and unscaledResult", () => {
  const program: LinearProgram = { objective: [1e-12, 3], rows: [row([1e-10, 2e-10], "<=", 1e-8), row([4, -0.5], ">=", -6)] };

  it("brings the largest magnitude into [1, 2), and is 0 where there is none or a shift would lose a digit", () => {
    assert.equal(unitExponent([1e-10, -3]), -1);
    assert.equal(unitExponent([1e-10]), 34);
    assert.equal(unitExponent([1]), 0);
    assert.equal(unitExponent([2]), -1);
    assert.equal(unitExponent([]), 0);
    assert.equal(unitExponent([0, -0]), 0);
    assert.equal(unitExponent([Number.NaN]), 0);
    assert.equal(unitExponent([Number.POSITIVE_INFINITY]), 0);
    assert.equal(unitExponent([1e300], [Number.MIN_VALUE]), 0);
    assert.equal(unitExponent([1e-300], [1e300]), 0);
  });

  it("scales rows, then columns, then the objective, each to a largest entry in [1, 2), the right side with its row", () => {
    const scaling = programScaling(program);
    const scaled = scaledProgram(program, scaling);
    const largest = (values: number[]): number => Math.max(...values.map(Math.abs));
    [0, 1].forEach((column) => {
      const size = largest(scaled.rows.map((each) => each.coefficients[column] ?? 0));
      assert.ok(size >= 1 && size < 2, `${column}`);
    });
    const objective = largest(scaled.objective);
    assert.ok(objective >= 1 && objective < 2);
    assert.equal(scaled.rows[0]?.rhs, 1e-8 * 2 ** (scaling.rows[0] ?? 0));
  });

  it("passes a result with no optimum through, and shifts x, the objective and the prices back", () => {
    const scaling = { rows: [3, -2], columns: [1, -1], objective: 4 };
    assert.deepEqual(unscaledResult({ kind: "infeasible" }, program, scaling), { kind: "infeasible" });
    const back = unscaledResult({ kind: "optimal", x: [1, 8], value: 0, prices: { rows: [16, 16], variables: [32, 32] } }, program, scaling);
    assert.deepEqual(back, { kind: "optimal", x: [2, 4], value: 2e-12 + 12, prices: { rows: [8, 0.25], variables: [1, 4] } });
  });
});

const optimum = (x: number[]): Attempt["result"] => ({ kind: "optimal", x, value: x[0] ?? 0 });
const tried = (result: Attempt["result"], doubt: Attempt["doubt"] = "none"): Attempt => ({ result, doubt });
const judge: Judge = { rows: [row([1, 1], "<=", 3)], objective: [1, 1], tolerance: TOLERANCE };

describe("isSurelyHigher and chosenResult", () => {
  it("calls a gain surely higher only past its rounding, terms both share cancelling", () => {
    assert.ok(isSurelyHigher([1e-12], [1], [0]));
    assert.ok(!isSurelyHigher([1], [1], [1 + 1e-16]));
    assert.ok(!isSurelyHigher([1], [0], [1]));
    assert.ok(isSurelyHigher([1e-10, 1, -1], [0.5, 1, 1], [0, 1, 1]));
    assert.ok(!isSurelyHigher([1, -1], [1e16, 1e16], [0, 0]));
    assert.ok(!isSurelyHigher([1, -1], [1e16 + 2, 1e16], [0, 0]));
  });

  it("keeps the given answer when it is not in doubt, whatever the scaled one says", () => {
    assert.deepEqual(chosenResult(tried(optimum([1, 0])), tried(optimum([2, 0])), judge), optimum([1, 0]));
    assert.deepEqual(chosenResult(tried({ kind: "infeasible" }), tried(optimum([2, 0])), judge), { kind: "infeasible" });
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }), tried(optimum([2, 0])), judge), { kind: "unbounded" });
  });

  it("replaces an optimum that misses a row by one that meets every row and is not below 0 in given units, or else answers infeasible", () => {
    assert.deepEqual(chosenResult(tried(optimum([0, 0]), "misses"), tried(optimum([2, 0])), judge), optimum([2, 0]));
    assert.deepEqual(chosenResult(tried(optimum([0, 0]), "misses"), tried(optimum([2, 0]), "gain"), judge), optimum([2, 0]));
    assert.deepEqual(chosenResult(tried(optimum([0, 0]), "misses"), tried(optimum([2, 0]), "misses"), judge), { kind: "infeasible" });
    assert.deepEqual(chosenResult(tried(optimum([0, 0]), "misses"), tried(optimum([5, 0])), judge), { kind: "infeasible" });
    assert.deepEqual(chosenResult(tried(optimum([0, 0]), "misses"), tried(optimum([4, -2])), judge), { kind: "infeasible" });
    assert.deepEqual(chosenResult(tried(optimum([0, 0]), "misses"), tried({ kind: "limit" }), judge), { kind: "infeasible" });
  });

  it("answers a doubted infeasible with an acceptable optimum only", () => {
    assert.deepEqual(chosenResult(tried({ kind: "infeasible" }, "infeasible"), tried(optimum([2, 0])), judge), optimum([2, 0]));
    assert.deepEqual(chosenResult(tried({ kind: "infeasible" }, "infeasible"), tried(optimum([5, 0])), judge), { kind: "infeasible" });
    assert.deepEqual(chosenResult(tried({ kind: "infeasible" }, "infeasible"), tried(optimum([2, 0]), "misses"), judge), { kind: "infeasible" });
    assert.deepEqual(chosenResult(tried({ kind: "infeasible" }, "infeasible"), tried({ kind: "unbounded" }), judge), { kind: "infeasible" });
  });

  it("answers a doubted ray with an acceptable optimum in no doubt only", () => {
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "ray"), tried(optimum([2, 0])), judge), optimum([2, 0]));
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "ray"), tried(optimum([2, 0]), "gain"), judge), { kind: "unbounded" });
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "ray"), tried(optimum([5, 0])), judge), { kind: "unbounded" });
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "ray"), tried({ kind: "unbounded" }), judge), { kind: "unbounded" });
  });

  it("takes a scaled optimum over one with a small gain left only when acceptable, no looser and surely higher", () => {
    assert.deepEqual(chosenResult(tried(optimum([1, 0]), "gain"), tried(optimum([2, 0])), judge), optimum([2, 0]));
    assert.deepEqual(chosenResult(tried(optimum([1, 0]), "gain"), tried(optimum([0, 1])), judge), optimum([1, 0]));
    assert.deepEqual(chosenResult(tried(optimum([1, 0]), "gain"), tried(optimum([0, 0])), judge), optimum([1, 0]));
    assert.deepEqual(chosenResult(tried(optimum([1, 0]), "gain"), tried(optimum([5, 0])), judge), optimum([1, 0]));
    assert.deepEqual(chosenResult(tried(optimum([1, 0]), "gain"), tried(optimum([4, -1])), judge), optimum([1, 0]));
    assert.deepEqual(chosenResult(tried(optimum([1, 0]), "gain"), tried(optimum([2, 0]), "misses"), judge), optimum([1, 0]));
    assert.deepEqual(chosenResult(tried(optimum([1, 0]), "gain"), tried({ kind: "limit" }), judge), optimum([1, 0]));
    const edge: Judge = { rows: [row([1, 0], "<=", 1e6)], objective: [1, 0], tolerance: TOLERANCE };
    assert.deepEqual(chosenResult(tried(optimum([1e6, 0]), "gain"), tried(optimum([1e6 + 5e-4, 0])), edge), optimum([1e6, 0]));
  });
});

describe("chosenResult at a ray", () => {
  it("answers a ray whose phase one missed a row with an acceptable optimum, or a settled infeasible or ray", () => {
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "unproven"), tried(optimum([2, 0])), judge), optimum([2, 0]));
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "unproven"), tried({ kind: "infeasible" }), judge), { kind: "infeasible" });
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "unproven"), tried({ kind: "infeasible" }, "infeasible"), judge), { kind: "unbounded" });
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "unproven"), tried({ kind: "unbounded" }, "ray"), judge), { kind: "unbounded" });
    assert.deepEqual(chosenResult(tried({ kind: "unbounded" }, "unproven"), tried(optimum([5, 0])), judge), { kind: "unbounded" });
  });

  it("answers a ray against an optimum with a small gain left only where the ray keeps every row and surely gains", () => {
    const open: Judge = { rows: [row([1, -1], "<=", 3)], objective: [1, 1], tolerance: TOLERANCE };
    const ray = (direction: number[]): Attempt => ({ result: { kind: "unbounded" }, doubt: "none", ray: direction });
    assert.deepEqual(chosenResult(tried(optimum([3, 0]), "gain"), ray([1, 1]), open), { kind: "unbounded" });
    assert.deepEqual(chosenResult(tried(optimum([3, 0]), "gain"), ray([1, 0]), open), optimum([3, 0]));
    assert.deepEqual(chosenResult(tried(optimum([3, 0]), "gain"), ray([-1, -1]), open), optimum([3, 0]));
    assert.deepEqual(chosenResult(tried(optimum([3, 0]), "gain"), tried({ kind: "unbounded" }), open), optimum([3, 0]));
  });
});

describe("rowMiss and meetsRow", () => {
  it("measures each kind of row's excess in units of its largest term", () => {
    assert.deepEqual(rowMiss(row([1, 1], "<=", 2), at([1, 3]), TOLERANCE)?.excess, 2 / 3);
    assert.equal(rowMiss(row([1, 1], "<=", 2), at([1, 0]), TOLERANCE)?.excess, 0);
    assert.equal(rowMiss(row([1, 1], ">=", 2), at([1, 0]), TOLERANCE)?.excess, 0.5);
    assert.equal(rowMiss(row([1, 1], ">=", 2), at([1, 3]), TOLERANCE)?.excess, 0);
    assert.equal(rowMiss(row([1], "=", 2), at([3]), TOLERANCE)?.excess, 1 - 2 / 3);
    assert.deepEqual(rowMiss(row([0], "=", 0), at([5]), TOLERANCE), { excess: 0, allowance: 0, rounding: 0 });
    assert.deepEqual(rowMiss(row([], "<=", 0), at([]), TOLERANCE), { excess: 0, allowance: 0, rounding: 0 });
  });

  it("allows the tolerance of the larger of the rhs and the products, not their sum, and no other row's size", () => {
    assert.ok(meetsRow(row([1e-10], "=", 1e-8), at([100]), TOLERANCE));
    assert.ok(!meetsRow(row([1e-10], "=", 1e-8), at([99.99]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 1), at([0]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 1e10 + 15), at([1e10]), TOLERANCE));
    assert.ok(meetsRow(row([1], "=", 1e10 + 5), at([1e10]), TOLERANCE));
    assert.ok(!meetsRow(row([0], "=", 1e-300), at([0]), TOLERANCE));
    assert.ok(meetsRow(row([0], "<=", 0), at([5]), TOLERANCE));
  });

  it("allows the error the point's values carry", () => {
    assert.ok(!meetsRow(row([1], "=", 0), at([4.5e-17], [0]), TOLERANCE));
    assert.ok(meetsRow(row([1], "=", 0), at([4.5e-17], [1e-17]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 0), at([4.5e-17], [1e-18]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 1e-11), at([0]), TOLERANCE));
  });

  it("does not overflow on finite inputs, and fails a term that is not finite", () => {
    assert.ok(!meetsRow(row([1], "=", 1.5e308), at([1e308]), TOLERANCE));
    assert.ok(meetsRow(row([1], "=", 1e308), at([1e308]), TOLERANCE));
    assert.ok(meetsRow(row([1, 1, -1], "<=", 1.5e308), at([1e308, 1e308, 1e308]), TOLERANCE));
    assert.ok(meetsRow(row([1e200], "<=", 1), at([1e-200]), TOLERANCE));
    assert.ok(meetsRow(row([-1e308], "<=", 0), at([2]), TOLERANCE));
    assert.ok(!meetsRow(row([1e308], "<=", 0), at([2]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "<=", 0), at([Number.NaN]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "<=", 0), at([0], [Number.POSITIVE_INFINITY]), TOLERANCE));
    assert.equal(rowMiss(row([1], "<=", 0), at([Number.POSITIVE_INFINITY]), TOLERANCE), null);
  });

  it("meets a right side no finite point can pass, and no other infinite one", () => {
    assert.ok(meetsRow(row([1], "<=", Infinity), at([1e308]), TOLERANCE));
    assert.ok(meetsRow(row([1], ">=", -Infinity), at([-1e308]), TOLERANCE));
    assert.ok(!meetsRow(row([1], ">=", Infinity), at([1e308]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", Infinity), at([1]), TOLERANCE));
    assert.ok(!meetsRow(row([1], "<=", Infinity), at([Number.NaN]), TOLERANCE));
  });

  it("needs every row met, each in its own terms", () => {
    const rows = [row([1], "=", 0), row([1], "=", 1), row([1], "<=", 1e10)];
    assert.ok(!meetsEveryRow(rows, at([0]), TOLERANCE));
    assert.ok(!meetsEveryRow(rows, at([1]), TOLERANCE));
    assert.ok(meetsEveryRow(rows.slice(1), at([1]), TOLERANCE));
    assert.ok(meetsEveryRow([], at([]), TOLERANCE));
  });
});

describe("isFeasibleEnd", () => {
  const zero = [row([1], "=", 0)];

  it("accepts rows met within the tolerance alone, whatever the former total test says", () => {
    assert.ok(meetsEveryRowExactly([row([1e-10], "=", 1e-8)], [100], TOLERANCE));
    assert.ok(isFeasibleEnd([row([1e-10], "=", 1e-8)], at([100]), 1, TOLERANCE));
  });

  it("lets rounding admit a point only where the former total test also does", () => {
    assert.ok(!meetsEveryRowExactly(zero, [4.5e-17], TOLERANCE));
    assert.ok(isFeasibleEnd(zero, at([4.5e-17], [1e-17]), 0, TOLERANCE));
    assert.ok(!isFeasibleEnd(zero, at([4.5e-17], [1e-17]), 1, TOLERANCE));
    assert.ok(!isFeasibleEnd(zero, at([4.5e-17], [1e-18]), 0, TOLERANCE));
  });

  it("refuses a missed row even where the former total test accepts it", () => {
    const boxed = [row([1], "=", 0), row([1], "=", 1), row([1], "<=", 1e10)];
    assert.ok(totalWithinSlack(1, boxed, TOLERANCE));
    assert.ok(!isFeasibleEnd(boxed, at([0]), 1, TOLERANCE));
  });

  it("forms products as given where they are finite, so a tiny coefficient beside a huge one still counts", () => {
    assert.ok(meetsRow(row([1e-20, 1e308], "=", 1), at([1e20, 0]), TOLERANCE));
    assert.ok(!meetsRow(row([1e-20, 1e308], "=", 2), at([1e20, 0]), TOLERANCE));
    assert.ok(meetsRow(row([1e308, 1e308], "<=", 1e308), at([0.5, 0.5]), TOLERANCE));
  });

  it("calls a point no looser only where it misses no row by more than another point, past rounding", () => {
    const rows = [row([1, 0], "<=", 1e6), row([0, 1], ">=", 1)];
    assert.ok(isNoLooser(rows, [1e6, 2], [1e6, 1]));
    assert.ok(isNoLooser(rows, [1e6 + 5e-4, 1], [1e6 + 5e-4, 1]));
    assert.ok(!isNoLooser(rows, [1e6 + 5e-4, 1], [1e6, 1]));
    assert.ok(!isNoLooser(rows, [0, 0.5], [0, 1]));
    assert.ok(!isNoLooser(rows, [Number.POSITIVE_INFINITY, 1], [0, 1]));
  });

  it("calls a direction a sure ray only when finite, not below 0, keeping every row and surely gaining", () => {
    const rows = [row([-1, 0], "<=", 3), row([-1e-12, 1], "=", 0)];
    assert.ok(isSureRay([row([1, -1], "<=", 3)], [1, 1], [1, 1], TOLERANCE));
    assert.ok(!isSureRay(rows, [1, 1], [1, 1], TOLERANCE));
    assert.ok(isSureRay(rows, [1, 1], [1, 1e-12], TOLERANCE));
    assert.ok(!isSureRay([row([1, -1], "<=", 3)], [1, 1], [1, 0], TOLERANCE));
    assert.ok(!isSureRay([row([1, -1], ">=", 3)], [1, 1], [0, 1], TOLERANCE));
    assert.ok(!isSureRay([], [1, 1], [1, -1], TOLERANCE));
    assert.ok(!isSureRay([], [1, -1], [1, 1], TOLERANCE));
    assert.ok(!isSureRay([], [1, 1], [0, 0], TOLERANCE));
    assert.ok(!isSureRay([], [1, 1], [Number.NaN, 1], TOLERANCE));
  });

  it("refuses a value below 0 past the tolerance and its rounding", () => {
    assert.ok(isNonNegative(at([0, 1, -1e-10]), TOLERANCE));
    assert.ok(!isNonNegative(at([0, -1]), TOLERANCE));
    assert.ok(isNonNegative(at([-1e-6], [1e-7]), TOLERANCE));
    assert.ok(!isNonNegative(at([Number.NaN]), TOLERANCE));
    assert.ok(!isFeasibleEnd([row([1], "<=", 5)], at([-1]), 0, TOLERANCE));
  });

  it("reads the former total test against the largest |rhs|, at least 1", () => {
    assert.ok(totalWithinSlack(1e-9, [row([1], "=", 0)], TOLERANCE));
    assert.ok(!totalWithinSlack(2e-9, [row([1], "=", 0)], TOLERANCE));
    assert.ok(totalWithinSlack(1, [row([1], "=", -1e9)], TOLERANCE));
    assert.ok(totalWithinSlack(0, [], TOLERANCE));
  });
});

describe("solveLinear on rows and objectives far from 1", () => {
  it("finds the infeasibility of x = 0 and x = 1 beside a large box", () => {
    assert.deepEqual(solveLinear({ objective: [0], rows: [row([1], "=", 0), row([1], "=", 1), row([1], "<=", 1e10)] }), { kind: "infeasible" });
  });

  it("solves a row whose coefficients are all tiny, and an objective that is", () => {
    const tiny = solveLinear({ objective: [0], rows: [row([1e-10], "=", 1e-8)] });
    assert.ok(tiny.kind === "optimal" && Math.abs((tiny.x[0] ?? 0) - 100) <= 100 * TOLERANCE, JSON.stringify(tiny));
    const cheap = solveLinear({ objective: [1e-12], rows: [row([1], "<=", 1)] });
    assert.ok(cheap.kind === "optimal" && cheap.x[0] === 1, JSON.stringify(cheap));
  });

  it("keeps a binding row whose entry is small beside its row, and a cost small beside another", () => {
    const binding = solveLinear({ objective: [1, 0], rows: [row([1, 1e12], "<=", 1), row([1, 0], "<=", 10)] });
    assert.ok(binding.kind === "optimal" && binding.x[0] === 1, JSON.stringify(binding));
    const unused = solveLinear({ objective: [-1e12, 1], rows: [row([0, 1], "<=", 3)] });
    assert.ok(unused.kind === "optimal" && unused.x[1] === 3, JSON.stringify(unused));
    assert.deepEqual(solveLinear({ objective: [-1e12, 1], rows: [] }), { kind: "unbounded" });
  });

  it("answers unbounded along a ray with no entry above 0 without a second solve, and a doubted one only past it", () => {
    const charges: number[] = [];
    assert.deepEqual(
      solveLinear({ objective: [1], rows: [row([-1], "<=", 1)] }, (cells) => charges.push(cells) < 0),
      { kind: "unbounded" },
    );
    assert.equal(charges.length, 2);
    assert.deepEqual(solveLinear({ objective: [1, 0], rows: [row([1e-12, -1], "<=", 1)] }), { kind: "unbounded" });
    const bounded = solveLinear({ objective: [1], rows: [row([1e-12], "<=", 1)] });
    assert.ok(bounded.kind === "optimal" && Math.abs((bounded.x[0] ?? 0) - 1e12) <= 1e12 * TOLERANCE, JSON.stringify(bounded));
  });

  it("solves a program whose phase one finds a column unbounded because its entries are below the tolerance", () => {
    const result = solveLinearProgram({
      c: [-2, 5],
      inequalities: {
        coefficients: [
          [9.313225746154785e-10, -1.862645149230957e-9],
          [7.275957614183426e-11, -1.4551915228366852e-11],
        ],
        rhs: [-9.313225746154785e-9, 7.275957614183426e-11],
      },
      equalities: { coefficients: [], rhs: [] },
      bounds: [
        { lower: Number.NEGATIVE_INFINITY, upper: 3 },
        { lower: -4, upper: Number.POSITIVE_INFINITY },
      ],
      whole: [false, false],
    });
    assert.ok("x" in result && Math.abs(result.fun - 16) <= 1e-9 * 16, JSON.stringify(result));
  });
});

describe("solveLinear's work budget", () => {
  it("answers limit when the budget stops either solve, never the other solve's answer", () => {
    const program: LinearProgram = { objective: [1e-12], rows: [row([1], "<=", 1)] };
    const free = solveLinear(program);
    assert.ok(free.kind === "optimal" && free.x[0] === 1, JSON.stringify(free));
    const charges = { count: 0 };
    const total = solveLinear(program, () => (charges.count += 1) < 0);
    assert.equal(total.kind, "optimal");
    Array.from({ length: charges.count }, (_, stop) => stop + 1).forEach((stopAt) => {
      const seen = { count: 0 };
      assert.deepEqual(
        solveLinear(program, () => (seen.count += 1) >= stopAt),
        { kind: "limit" },
        `stop at ${stopAt}`,
      );
    });
  });

  it("charges a cleanup pivot to the stop, and stops there when told", () => {
    const opposed = { objective: [0, 0], rows: [row([1, -1], "=", 0), row([-1, 1], "=", 0)] };
    const charges: number[] = [];
    assert.equal(solveLinear(opposed, (cells) => charges.push(cells) < 0).kind, "optimal");
    const [rows, width] = [2, 4];
    assert.deepEqual(charges, [rows * (width + 1), rows * (width + 1), (rows - 1) * (width + 1)]);
    const calls = { count: 0 };
    const stopAtCleanup = (): boolean => (calls.count += 1) === charges.length - 1;
    assert.deepEqual(solveLinear(opposed, stopAtCleanup), { kind: "limit" });
  });
});
