// The simplex's error bounds and its row-by-row feasibility test, both ways: what they accept and what they refuse.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { meetsEveryRow, meetsRow, rowMiss } from "../../src/engine/functions/simplex-feasibility-math.ts";
import { dividedRow, eliminatedRow, isSurelyPositive, isTie, quotientNoise, SURE, sumNoise } from "../../src/engine/functions/simplex-noise-math.ts";
import { solveLinear, type LinearRow } from "../../src/engine/functions/simplex-math.ts";

const TOLERANCE = 1e-9;
const row = (coefficients: number[], op: LinearRow["op"], rhs: number): LinearRow => ({ coefficients, op, rhs });

describe("simplex error bounds", () => {
  const exact = (cells: number[]): { cells: number[]; noise: number[] } => ({ cells, noise: cells.map(() => 0) });

  it("keeps an exact row exact until it is divided or a nonzero multiple is subtracted", () => {
    assert.deepEqual(eliminatedRow(exact([0, 5, 7]), 0, exact([1, 2, 3])), exact([0, 5, 7]));
    assert.deepEqual(dividedRow(exact([2, 4, 0]), 0).cells, [1, 2, 0]);
    assert.ok((dividedRow(exact([3, 1, 0]), 0).noise[1] ?? 0) > 0);
    assert.equal(dividedRow(exact([3, 1, 0]), 0).noise[2], 0);
    const eliminated = eliminatedRow(exact([2, 1, 5]), 0, exact([1, 3, 1]));
    assert.deepEqual(eliminated.cells, [0, -5, 3]);
    assert.ok(eliminated.noise.every((noise) => noise > 0));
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

  it("bounds a quotient's error and calls values a tie only within their bounds", () => {
    assert.ok(quotientNoise({ value: 1, noise: 0 }, { value: 3, noise: 0 }) > 0);
    assert.equal(quotientNoise({ value: 0, noise: 0 }, { value: 3, noise: 0 }), 0);
    assert.ok(quotientNoise({ value: 1, noise: 1e-16 }, { value: 1e-3, noise: 0 }) > 1e-14);
    assert.ok(isTie({ value: 1e-10, noise: 1e-20 }, { value: 1e-10, noise: 1e-20 }, TOLERANCE));
    assert.ok(!isTie({ value: 1.3e-10, noise: 1e-20 }, { value: 1.2e-11, noise: 1e-20 }, TOLERANCE));
    assert.ok(isTie({ value: 1, noise: 1e-12 }, { value: 1 + 1e-11, noise: 1e-12 }, TOLERANCE));
    assert.ok(!isTie({ value: 1, noise: 1 }, { value: 2, noise: 1 }, TOLERANCE));
    assert.ok(!isTie({ value: 1, noise: 0 }, { value: 1 + 1e-12, noise: 0 }, TOLERANCE));
  });

  it("counts a value as positive past the fixed tolerance, or past SURE times its bound", () => {
    assert.ok(isSurelyPositive(2e-9, 1, TOLERANCE));
    assert.ok(isSurelyPositive(1e-30, 0, TOLERANCE));
    assert.ok(isSurelyPositive(1e-12, 1e-14, TOLERANCE));
    assert.ok(!isSurelyPositive(1e-12, 1e-13, TOLERANCE));
    assert.ok(!isSurelyPositive(SURE * 1e-20, 1e-20, TOLERANCE));
    assert.ok(!isSurelyPositive(0, 0, TOLERANCE));
    assert.ok(!isSurelyPositive(-1, 0, TOLERANCE));
    assert.ok(!isSurelyPositive(Number.NaN, 0, TOLERANCE));
  });
});

describe("rowMiss and meetsRow", () => {
  it("measures each kind of row's excess in units of its largest term", () => {
    assert.deepEqual(rowMiss(row([1, 1], "<=", 2), [1, 3], [0, 0], TOLERANCE)?.excess, 2 / 3);
    assert.equal(rowMiss(row([1, 1], "<=", 2), [1, 0], [0, 0], TOLERANCE)?.excess, 0);
    assert.equal(rowMiss(row([1, 1], ">=", 2), [1, 0], [0, 0], TOLERANCE)?.excess, 0.5);
    assert.equal(rowMiss(row([1, 1], ">=", 2), [1, 3], [0, 0], TOLERANCE)?.excess, 0);
    assert.equal(rowMiss(row([1], "=", 2), [3], [0], TOLERANCE)?.excess, 1 - 2 / 3);
    assert.deepEqual(rowMiss(row([0], "=", 0), [5], [0], TOLERANCE), { excess: 0, allowance: 0 });
    assert.deepEqual(rowMiss(row([], "<=", 0), [], [], TOLERANCE), { excess: 0, allowance: 0 });
  });

  it("allows the tolerance of the larger of the rhs and the products, not their sum, and no other row's size", () => {
    assert.ok(meetsRow(row([1e-10], "=", 1e-8), [100], [0], TOLERANCE));
    assert.ok(!meetsRow(row([1e-10], "=", 1e-8), [99.99], [0], TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 1), [0], [0], TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 1e10 + 15), [1e10], [0], TOLERANCE));
    assert.ok(meetsRow(row([1], "=", 1e10 + 5), [1e10], [0], TOLERANCE));
    assert.ok(!meetsRow(row([0], "=", 1e-300), [0], [0], TOLERANCE));
    assert.ok(meetsRow(row([0], "<=", 0), [5], [0], TOLERANCE));
  });

  it("allows the error the point's values carry", () => {
    assert.ok(!meetsRow(row([1], "=", 0), [4.5e-17], [0], TOLERANCE));
    assert.ok(meetsRow(row([1], "=", 0), [4.5e-17], [1e-17], TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 0), [4.5e-17], [1e-18], TOLERANCE));
  });

  it("does not overflow, and fails a term that is not finite", () => {
    assert.ok(!meetsRow(row([1], "=", 1.5e308), [1e308], [0], TOLERANCE));
    assert.ok(meetsRow(row([1], "=", 1e308), [1e308], [0], TOLERANCE));
    assert.ok(meetsRow(row([1, 1, -1], "<=", 1.5e308), [1e308, 1e308, 1e308], [0, 0, 0], TOLERANCE));
    assert.equal(rowMiss(row([1e200], "<=", 1), [1e200], [0], TOLERANCE), null);
    assert.ok(!meetsRow(row([1], "<=", 0), [Number.NaN], [0], TOLERANCE));
    assert.ok(!meetsRow(row([1], "<=", 0), [0], [Number.POSITIVE_INFINITY], TOLERANCE));
  });

  it("needs every row met, each in its own terms", () => {
    const rows = [row([1], "=", 0), row([1], "=", 1), row([1], "<=", 1e10)];
    assert.ok(!meetsEveryRow(rows, [0], [0], TOLERANCE));
    assert.ok(!meetsEveryRow(rows, [1], [0], TOLERANCE));
    assert.ok(meetsEveryRow(rows.slice(1), [1], [0], TOLERANCE));
    assert.ok(meetsEveryRow([], [], [], TOLERANCE));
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

  it("charges a cleanup pivot to the stop, and stops there when told", () => {
    const opposed = { objective: [0, 0], rows: [row([1, -1], "=", 0), row([-1, 1], "=", 0)] };
    const charges: number[] = [];
    assert.equal(solveLinear(opposed, (cells) => charges.push(cells) < 0).kind, "optimal");
    assert.equal(charges.length, 3, JSON.stringify(charges));
    const calls = { count: 0 };
    const stopAtCleanup = (): boolean => (calls.count += 1) === charges.length - 1;
    assert.deepEqual(solveLinear(opposed, stopAtCleanup), { kind: "limit" });
  });
});
