// The simplex's power-of-two scaling and its row-by-row feasibility test, both ways: what they accept and what they
// refuse, and that a scaled program's answer shifted back is the given program's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { meetsEveryRow, meetsRow, rowExcess, rowRounding } from "../../src/engine/functions/simplex-feasibility-math.ts";
import { programScaling, scaledProgram, unitExponent, unscaledResult } from "../../src/engine/functions/simplex-scaling-math.ts";
import { solveLinear, type LinearProgram, type LinearRow } from "../../src/engine/functions/simplex-math.ts";

const TOLERANCE = 1e-9;
const SMALLEST_SUBNORMAL = 5e-324;
const row = (coefficients: number[], op: LinearRow["op"], rhs: number): LinearRow => ({ coefficients, op, rhs });

describe("unitExponent", () => {
  it("brings the largest magnitude into [1, 2)", () => {
    assert.equal(unitExponent([1e-10, -3]), -1);
    assert.equal(unitExponent([1e-10]), 34);
    assert.equal(unitExponent([1]), 0);
    assert.equal(unitExponent([1.9999999999999998]), 0);
    assert.equal(unitExponent([2]), -1);
    assert.equal(unitExponent([-Number.MAX_VALUE]), -1023);
    [1e-300, 3e7, 0.75, 1e300].forEach((value) => {
      const scaled = value * 2 ** unitExponent([value]);
      assert.ok(scaled >= 1 && scaled < 2, `${value}`);
    });
  });

  it("is 0 with nothing to measure, all zeros, or no finite magnitude", () => {
    assert.equal(unitExponent([]), 0);
    assert.equal(unitExponent([0, -0]), 0);
    assert.equal(unitExponent([Number.NaN]), 0);
    assert.equal(unitExponent([Number.POSITIVE_INFINITY]), 0);
  });

  it("is 0 when shifting what it carries would lose a digit or overflow", () => {
    assert.equal(unitExponent([1e300], [SMALLEST_SUBNORMAL]), 0);
    assert.equal(unitExponent([1e-300], [1e300]), 0);
    assert.equal(unitExponent([1e-10], [1e-8]), 34);
  });
});

describe("programScaling, scaledProgram and unscaledResult", () => {
  const program: LinearProgram = { objective: [1e-12, 3], rows: [row([1e-10, 2e-10], "<=", 1e-8), row([4, -0.5], ">=", -6)] };

  it("scales rows, then columns, then the objective, each to a largest entry in [1, 2)", () => {
    const scaled = scaledProgram(program, programScaling(program));
    const largest = (values: number[]): number => Math.max(...values.map(Math.abs));
    scaled.rows.forEach((each) => assert.ok(largest(each.coefficients) < 2 + TOLERANCE, JSON.stringify(each)));
    [0, 1].forEach((column) => {
      const size = largest(scaled.rows.map((each) => each.coefficients[column] ?? 0));
      assert.ok(size >= 1 && size < 2, `${column}`);
    });
    const objective = largest(scaled.objective);
    assert.ok(objective >= 1 && objective < 2);
  });

  it("passes a result with no optimum through, and shifts x, the objective and the prices back", () => {
    const scaling = { rows: [3, -2], columns: [1, -1], objective: 4 };
    assert.deepEqual(unscaledResult({ kind: "infeasible" }, program, scaling), { kind: "infeasible" });
    assert.deepEqual(unscaledResult({ kind: "limit" }, program, scaling), { kind: "limit" });
    const back = unscaledResult({ kind: "optimal", x: [1, 8], value: 0, prices: { rows: [16, 16], variables: [32, 32] } }, program, scaling);
    assert.deepEqual(back, { kind: "optimal", x: [2, 4], value: 2e-12 + 12, prices: { rows: [8, 0.25], variables: [1, 4] } });
    assert.deepEqual(unscaledResult({ kind: "optimal", x: [1, 8], value: 0 }, program, scaling), { kind: "optimal", x: [2, 4], value: 2e-12 + 12 });
  });

  it("leaves a program already at unit scale as it is", () => {
    const unit: LinearProgram = { objective: [1, -1.5], rows: [row([1, 1], "<=", 4), row([-1.25, 1], "=", 1)] };
    assert.deepEqual(programScaling(unit), { rows: [0, 0], columns: [0, 0], objective: 0 });
    assert.deepEqual(scaledProgram(unit, programScaling(unit)), unit);
  });
});

describe("rowExcess, rowRounding and meetsRow", () => {
  it("measures how far each kind of row is broken, and 0 where it is met", () => {
    assert.equal(rowExcess(row([1, 1], "<=", 2), [1, 3]), 2);
    assert.equal(rowExcess(row([1, 1], "<=", 2), [1, 0]), 0);
    assert.equal(rowExcess(row([1, 1], ">=", 2), [1, 0]), 1);
    assert.equal(rowExcess(row([1, 1], ">=", 2), [1, 3]), 0);
    assert.equal(rowExcess(row([1], "=", 2), [1]), 1);
    assert.equal(rowExcess(row([1], "=", 2), [3]), 1);
    assert.equal(rowExcess(row([], "=", 0), []), 0);
    assert.ok(Number.isNaN(rowExcess(row([1], "=", 2), [Number.NaN])));
  });

  it("allows the rounding of the row's own products and right side, not a scale from elsewhere", () => {
    assert.equal(rowRounding(row([2, -3], "<=", 4), [1, 1], TOLERANCE), TOLERANCE * 9);
    assert.ok(meetsRow(row([1e-10], "=", 1e-8), [100], TOLERANCE));
    assert.ok(meetsRow(row([1e10, 1], "=", 1e10), [1, 1e-3], TOLERANCE));
    assert.ok(!meetsRow(row([1e-10], "=", 1e-8), [99.99], TOLERANCE));
    assert.ok(!meetsRow(row([1], "=", 1), [0], TOLERANCE));
    assert.ok(!meetsRow(row([0], "=", 1e-300), [0], TOLERANCE));
    assert.ok(meetsRow(row([0], "<=", 0), [5], TOLERANCE));
    assert.ok(!meetsRow(row([1], "<=", 0), [Number.NaN], TOLERANCE));
  });

  it("needs every row met, each in its own terms", () => {
    const rows = [row([1], "=", 0), row([1], "=", 1), row([1], "<=", 1e10)];
    assert.ok(!meetsEveryRow(rows, [0], TOLERANCE));
    assert.ok(!meetsEveryRow(rows, [1], TOLERANCE));
    assert.ok(meetsEveryRow(rows.slice(1), [1], TOLERANCE));
    assert.ok(meetsEveryRow([], [], TOLERANCE));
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
});
