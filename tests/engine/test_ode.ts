// ODE.SOLVE, which Excel and Google Sheets do not have. Checked against scipy 1.18.1's solve_ivp
// (fixtures/ode-reference.json, from tests/tools/generate_ode_reference.py): the same tableaux and step-size
// controller give the same steps, so every row agrees with scipy far inside the tolerances, and a problem
// scipy fails on fails here. Then closed forms, the argument rules both ways, the evaluation budget, and
// generated properties, which print their seed; rerun one with ODE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials } from "./seededRandom.ts";
import { MAX_EVALUATIONS, solveOde, timesFit, type OdeMethod } from "../../src/engine/functions/ode-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// scipy and the engine take the same steps; what is left is rounding, which an error norm at rounding level
// carries into the next step's size. Rows must agree within this share of the case's rtol, or the floor.
const RTOL_SHARE = 1e-3;
const AGREEMENT_FLOOR = 1e-9;

interface ReferenceCase {
  formula: string;
  rows: number[][] | null;
  rtol: number;
}

const isRows = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number"));

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "rtol") === "number" &&
  (Reflect.get(value, "rows") === null || isRows(Reflect.get(value, "rows")));

const cases = referenceCases("ode-reference.json", isReferenceCase);

const spilled = (formula: string): unknown[][] => spilledBeside(formula, [[""]]);

const close = (actual: unknown, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

describe("ODE.SOLVE agrees with scipy's solve_ivp", () => {
  cases.forEach(({ formula, rows, rtol }) => {
    it(formula, () => {
      const answer = spilled(formula);
      if (rows === null) return assert.deepEqual(answer, [["#NUM!"]]);
      assert.equal(answer.length, rows.length, "the same number of rows, so the same steps");
      const agreement = Math.max(AGREEMENT_FLOOR, RTOL_SHARE * rtol);
      rows.forEach((row, r) =>
        row.forEach((expected, c) => assert.ok(close(answer[r]?.[c], expected, agreement), `row ${r} column ${c}: ${String(answer[r]?.[c])} vs ${expected}`)),
      );
    });
  });
});

describe("closed forms", () => {
  it("decay and the harmonic oscillator at tight tolerances", () => {
    const decay = spilled("=ODE.SOLVE(LAMBDA(t, y, -0.5*y), {0, 10}, 2, SEQUENCE(11, 1, 0), , 1E-10, 1E-12)");
    decay.forEach(([t, y]) => assert.ok(typeof t === "number" && close(y, 2 * Math.exp(-t / 2), 1e-8), `${String(t)} ${String(y)}`));
    const oscillator = spilled('=ODE.SOLVE(LAMBDA(t, y, HSTACK(INDEX(y, 2), -INDEX(y, 1))), {0, 6}, {1, 0}, {1;2;3;6}, "DOP853", 1E-10, 1E-12)');
    oscillator.forEach(([t, position, velocity]) => {
      assert.ok(typeof t === "number" && close(position, Math.cos(t), 1e-8) && close(velocity, -Math.sin(t), 1e-8), String(t));
    });
  });

  it("integrates backwards over a decreasing span and answers the requested times in their order", () => {
    const rows = spilled("=ODE.SOLVE(LAMBDA(t, y, y), {1, 0}, EXP(1), {1;0.5;0}, , 1E-10, 1E-12)");
    assert.deepEqual(
      rows.map(([t]) => t),
      [1, 0.5, 0],
    );
    rows.forEach(([t, y]) => assert.ok(typeof t === "number" && close(y, Math.exp(t), 1e-8)));
  });
});

describe("ODE.SOLVE's arguments", () => {
  it("answers one row for an empty span, and a column of y0 as a row of components", () => {
    assert.deepEqual(spilled("=ODE.SOLVE(LAMBDA(t, y, y), {2, 2}, {1;3})"), [[2, 1, 3]]);
    const [first] = spilled("=ODE.SOLVE(LAMBDA(t, y, 0*y), {0, 1}, {1;3}, {0;1})");
    assert.deepEqual(first, [0, 1, 3]);
  });

  it("answers #VALUE! for a LAMBDA of another arity, an answer of the wrong length or kind, a bad span, y0 or method", () => {
    [
      "=ODE.SOLVE(LAMBDA(y, -y), {0, 1}, 1)",
      "=ODE.SOLVE(LAMBDA(t, y, HSTACK(y, y)), {0, 1}, 1)",
      "=ODE.SOLVE(LAMBDA(t, y, -INDEX(y, 1)), {0, 1}, {1, 2})",
      '=ODE.SOLVE(LAMBDA(t, y, "a"), {0, 1}, 1)',
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1, 2}, 1)",
      '=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, "a")',
      '=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , "Radau")',
      "=ODE.SOLVE(5, {0, 1}, 1)",
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
  });

  it("answers #NUM! for times outside the span or out of order, a negative tolerance and a blow-up; the LAMBDA's error as itself", () => {
    [
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, {0;2})",
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, {0.5;0.2})",
      "=ODE.SOLVE(LAMBDA(t, y, -y), {1, 0}, 1, {0.2;0.5})",
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , -1)",
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , -1)",
      "=ODE.SOLVE(LAMBDA(t, y, y^2), {0, 2}, 1)",
    ].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, NA()), {0, 1}, 1)"), "#N/A");
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, 1/(t-0.5)), {0, 1}, 1)"), "#DIV/0!");
  });
});

describe("timesFit", () => {
  it("accepts times inside the span running towards its end, and nothing else", () => {
    assert.ok(timesFit([0, 0.5, 1], 0, 1));
    assert.ok(timesFit([1, 0.5, 0], 1, 0));
    assert.ok(timesFit([], 0, 1));
    assert.ok(!timesFit([0, 0, 1], 0, 1));
    assert.ok(!timesFit([0.5, 0.2], 0, 1));
    assert.ok(!timesFit([-0.1], 0, 1));
    assert.ok(!timesFit([0.2, 0.5], 1, 0));
  });
});

describe("the evaluation budget", () => {
  it("a stiff problem stops at the budget with #NUM!, every evaluation told to the meter", () => {
    const state = { steps: 0 };
    const stiff = solveOde(
      (t, y) => [-1e6 * ((y[0] ?? 0) - Math.cos(t))],
      0,
      100,
      [0],
      { method: "rk45", rtol: 1e-3, atol: 1e-6 },
      (steps) => void (state.steps += steps),
    );
    assert.deepEqual(stiff, NUM_ERROR);
    assert.ok(state.steps > 0 && state.steps <= MAX_EVALUATIONS, String(state.steps));
  });
});

const baseSeed = Number(process.env["ODE_SEED"] ?? Date.now() % 1_000_000);

describe(`generated problems (seed ${baseSeed}; rerun with ODE_SEED=${baseSeed})`, () => {
  it("y' = k·y reaches y0·e^(k·t) at every requested time, with either method", () => {
    forTrials(baseSeed, 60, (random) => {
      const [rate, start, end] = [4 * random() - 2, 10 * random() - 5, 0.5 + 4 * random()];
      const times = [0, end / 3, end / 2, end];
      (["rk45", "dop853"] satisfies OdeMethod[]).forEach((method) => {
        const rows = solveOde((_t, y) => [rate * (y[0] ?? 0)], 0, end, [start], { method, rtol: 1e-10, atol: 1e-12, times });
        assert.ok(!isSpreadsheetErrorValue(rows), `${rate} ${start} ${end}`);
        assert.deepEqual(
          rows.map(({ t }) => t),
          times,
        );
        rows.forEach(({ t, y }) => assert.ok(close(y[0], start * Math.exp(rate * t), 1e-7), `${method} ${rate} ${start} ${t}`));
      });
    });
  });

  it("integrating forward and then back from the end returns to the start", () => {
    forTrials(baseSeed + 1, 40, (random) => {
      const [a, b] = [random() + 0.5, random() + 0.5];
      const f = (_t: number, y: readonly number[]): number[] => [a * (y[1] ?? 0), -b * (y[0] ?? 0)];
      const start = [2 * random() - 1, 2 * random() - 1];
      const end = 1 + 3 * random();
      const forward = solveOde(f, 0, end, start, { method: "dop853", rtol: 1e-11, atol: 1e-13 });
      assert.ok(!isSpreadsheetErrorValue(forward));
      const reached = forward.at(-1)?.y ?? [];
      const back = solveOde(f, end, 0, reached, { method: "dop853", rtol: 1e-11, atol: 1e-13 });
      assert.ok(!isSpreadsheetErrorValue(back));
      back.at(-1)?.y.forEach((value, i) => assert.ok(Math.abs(value - (start[i] ?? 0)) < 1e-8, `${a} ${b} ${end}`));
    });
  });
});
