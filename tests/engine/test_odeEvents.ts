// ODE.SOLVE's events. Checked against scipy 1.18.1's solve_ivp with events= (fixtures/ode-event-reference.json,
// from tests/tools/generate_ode_event_reference.py): the same steps, the same zero crossing test and brentq on
// the same dense output give the same event times and rows. Then closed forms, the argument rules both ways,
// and generated properties, which print their seed; rerun one with ODE_EVENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials } from "./seededRandom.ts";
import { solveOde, type OdeOptions } from "../../src/engine/functions/ode-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// The engine and scipy take the same steps; rows must agree within this share of the case's rtol, or the floor.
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

const cases = referenceCases("ode-event-reference.json", isReferenceCase);

const spilled = (formula: string): unknown[][] => spilledBeside(formula, [[""]]);

const close = (actual: unknown, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

describe("ODE.SOLVE's events agree with scipy's solve_ivp", () => {
  cases.forEach(({ formula, rows, rtol }) => {
    it(formula, () => {
      const answer = spilled(formula);
      if (rows === null) return assert.deepEqual(answer, [["#N/A"]]);
      assert.equal(answer.length, rows.length, "the same rows, so the same steps and events");
      const agreement = Math.max(AGREEMENT_FLOOR, RTOL_SHARE * rtol);
      rows.forEach((row, r) =>
        row.forEach((expected, c) => assert.ok(close(answer[r]?.[c], expected, agreement), `row ${r} column ${c}: ${String(answer[r]?.[c])} vs ${expected}`)),
      );
    });
  });
});

describe("closed forms", () => {
  it("a projectile thrown up at 10 lands at 20/9.81, where the answer ends", () => {
    const rows = spilled("=ODE.SOLVE(LAMBDA(t, y, HSTACK(INDEX(y, 2), -9.81)), {0, 100}, {0, 10}, , , 1E-10, 1E-12, LAMBDA(t, y, INDEX(y, 1)), , -1)");
    const [t, height, speed] = rows.at(-1) ?? [];
    assert.ok(close(t, 20 / 9.81, 1e-12) && close(height, 0, 1e-12) && close(speed, -10, 1e-12), String(rows.at(-1)));
  });

  it("finds the event time to brentq's 4ε, not its default absolute tolerance", () => {
    const rows = spilled("=ODE.SOLVE(LAMBDA(t, y, 1), {0, 1}, 0, , , , , LAMBDA(t, y, t^2 - 0.1))");
    assert.ok(Math.abs(Number(rows.at(-1)?.[0]) - Math.sqrt(0.1)) < 1e-14, String(rows.at(-1)));
  });

  it("records every zero of cos t over the span, or only the rising or falling ones", () => {
    const zeros = (direction: number): unknown[] =>
      spilled(
        `=ODE.SOLVE(LAMBDA(t, y, HSTACK(INDEX(y, 2), -INDEX(y, 1))), {0, 10}, {1, 0}, , "DOP853", 1E-10, 1E-12, LAMBDA(t, y, INDEX(y, 1)), FALSE, ${direction})`,
      ).map(([t]) => t);
    const expected = [0.5, 1.5, 2.5].map((k) => k * Math.PI);
    zeros(0).forEach((t, k) => assert.ok(close(t, expected[k] ?? NaN, 1e-9), String(t)));
    assert.equal(zeros(0).length, expected.length);
    assert.deepEqual(zeros(1).length, 1);
    assert.ok(close(zeros(1)[0], 1.5 * Math.PI, 1e-9));
    assert.deepEqual(zeros(-1).length, 2);
  });
});

describe("the event's arguments", () => {
  it("a recorded event that never happens is #N/A; a terminal one leaves the whole solution", () => {
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(t, y, y + 1), FALSE)"), "#N/A");
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, -y), {0, 0}, 1, , , , , LAMBDA(t, y, y), FALSE)"), "#N/A");
    const whole = spilled("=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, {0;1})");
    assert.deepEqual(spilled("=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, {0;1}, , , , LAMBDA(t, y, y + 1))"), whole);
  });

  it("answers #VALUE! for an event LAMBDA of another arity or an answer of other than one number; its error as itself", () => {
    [
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(y, y))",
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(t, y, HSTACK(y, y)))",
      '=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(t, y, "a"))',
      "=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , 5)",
      '=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(t, y, y), "x")',
      '=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(t, y, y), , "x")',
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(t, y, NA()))"), "#N/A");
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, -y), {0, 1}, 1, , , , , LAMBDA(t, y, y), NA(), 1/0)"), "#N/A");
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, 1), {0, 1}, 0, , , , , LAMBDA(t, y, IF(t > 0, NA(), 1)))"), "#N/A");
    assert.equal(formulaValue("=ODE.SOLVE(LAMBDA(t, y, 1), {0, 1}, 0, , , , , LAMBDA(t, y, IF(AND(t > 0.4, t < 0.6), 1/0, t - 0.5)))"), "#DIV/0!");
  });
});

const baseSeed = Number(process.env["ODE_EVENT_SEED"] ?? Date.now() % 1_000_000);

describe(`generated problems (seed ${baseSeed}; rerun with ODE_EVENT_SEED=${baseSeed})`, () => {
  it("y' = k·y stops where y crosses a level, at ln(level/y0)/k", () => {
    forTrials(baseSeed, 40, (random) => {
      const [rate, start] = [-(0.2 + random()), 1 + 4 * random()];
      const level = start * (0.1 + 0.8 * random());
      const options: OdeOptions = { method: "rk45", rtol: 1e-10, atol: 1e-12, event: { g: (_t, y) => (y[0] ?? 0) - level, terminal: true, direction: 0 } };
      const rows = solveOde((_t, y) => [rate * (y[0] ?? 0)], 0, 100, [start], options);
      assert.ok(!isSpreadsheetErrorValue(rows));
      const last = rows.at(-1);
      assert.ok(close(last?.t, Math.log(level / start) / rate, 1e-8) && close(last?.y[0], level, 1e-9), `${rate} ${start} ${level}`);
    });
  });

  it("an event that never fires leaves every row as it is without one", () => {
    forTrials(baseSeed + 1, 30, (random) => {
      const [a, end] = [random() + 0.5, 1 + 5 * random()];
      const f = (_t: number, y: readonly number[]): number[] => [a * (y[1] ?? 0), -a * (y[0] ?? 0)];
      const base: OdeOptions = { method: random() < 0.5 ? "rk45" : "dop853", rtol: 1e-6, atol: 1e-9, times: [0, end / 2, end] };
      const without = solveOde(f, 0, end, [1, 0], base);
      const silent = solveOde(f, 0, end, [1, 0], { ...base, event: { g: () => 1, terminal: true, direction: 0 } });
      assert.deepEqual(silent, without);
    });
  });
});
