// A documented limit of MINIMIZE's SLSQP: where more rows meet at a step than are independent there, its multipliers are
// a choice, and MINIMIZE can take another path than scipy and stop at a point that is no minimum. scipy stops there too
// without the extra rows (fixtures/minimize-equal-step-reference.json, from tests/tools/generate_minimize_equal_step_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forwardGradient } from "../../src/engine/functions/forward-difference-math.ts";
import { identityFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import type { VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import { subproblemStep, type Step } from "../../src/engine/functions/slsqp-subproblem-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { LOCATION_TOLERANCE, scale, spilled } from "./minimizeConstraintsShared.ts";
import { field, isNumbers } from "./fixtureGuards.ts";
import { referenceCases } from "./referenceFixture.ts";

interface EqualStepCase {
  formula: string;
  lambda: string;
  rows: number[][];
  rhs: number[];
  lower: (number | null)[];
  upper: (number | null)[];
  held: number;
  rank: number;
  start: number[];
  all_rows: boolean;
  minimum: number[];
  stop: number[];
  remedy: string;
  scipy_x: number[][];
  scipy_from_stop: number[][];
}

const isAnswers = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);

const isSide = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((entry) => entry === null || typeof entry === "number");

const isEqualStepCase = (value: unknown): value is EqualStepCase => {
  if (typeof value !== "object" || value === null) return false;
  return (
    ["formula", "lambda"].every((key) => typeof field(value, key) === "string") &&
    ["held", "rank"].every((key) => typeof field(value, key) === "number") &&
    ["lower", "upper"].every((key) => isSide(field(value, key))) &&
    typeof field(value, "all_rows") === "boolean" &&
    ["restart", "scale", "both", "none"].some((remedy) => remedy === field(value, "remedy")) &&
    ["start", "minimum", "stop", "rhs"].every((key) => isNumbers(field(value, key))) &&
    ["scipy_x", "scipy_from_stop", "rows"].every((key) => isAnswers(field(value, key)))
  );
};

const assertBeside = (x: number[], expected: number[], context: string): void =>
  expected.forEach((value, at) => assert.ok(Math.abs((x[at] ?? Number.NaN) - value) <= LOCATION_TOLERANCE * scale(value), `${context}: ${String(x)}`));

// What lifts a nearly flat f's changes above Kraft's 1E-6.
const SCALE_UP = 1000;

/** MINIMIZE's x from the start given, with f times `factor`. */
function searchedFrom(given: EqualStepCase, start: number[], factor = 1): number[] {
  const answer = spilled(given.formula.replace("START", `{${start.join(",")}}`).replace("SCALED(", `${factor}*(`));
  assert.ok(isNumbers(answer), String(answer));
  return answer.slice(0, start.length);
}

// How far the first step's multipliers may be from a valid set: rounding on numbers of their size.
const ROUNDING = 1e-12;

const dot = (a: number[], b: number[]): number => a.reduce((total, value, at) => total + value * (b[at] ?? 0), 0);

const shiftedBox = (given: EqualStepCase): VariableBound[] =>
  given.start.map((x, k) => ({ lower: (given.lower[k] ?? -Infinity) - x, upper: (given.upper[k] ?? Infinity) - x }));

interface FirstStep {
  gradient: number[];
  step: Step;
}

/** The engine's own subproblem at the start, where B is the identity, with f differenced as the search does. */
function firstStep(given: EqualStepCase): FirstStep {
  const value = (x: number[]): number => Number(spilled(`=LET(p,{${x.join(",")}},${given.lambda})`)[0]);
  const box = given.start.map((_, k) => ({ lower: given.lower[k] ?? -Infinity, upper: given.upper[k] ?? Infinity }));
  const gradient = forwardGradient(value, given.start, value(given.start), box);
  assert.ok(!isSpreadsheetErrorValue(gradient), "the gradient");
  const step = subproblemStep({
    curvature: identityFactor(given.start.length),
    gradient,
    box: shiftedBox(given),
    inequalityValues: given.rows.map((row, at) => dot(row, given.start) - (given.rhs[at] ?? 0)),
    inequalityGradients: given.rows,
    equalityValues: [],
    equalityGradients: [],
  });
  assert.ok(!isSpreadsheetErrorValue(step), "the step");
  return { gradient, step };
}

/** λ ≥ 0, and 0 on each row the step does not land on. */
function assertOnHeldRows(given: EqualStepCase, { step }: FirstStep): void {
  const x = given.start.map((entry, k) => entry + (step.d[k] ?? 0));
  step.inequalityMultipliers.forEach((multiplier, at) => {
    const lands = Math.abs(dot(given.rows[at] ?? [], x) - (given.rhs[at] ?? 0)) <= ROUNDING;
    assert.ok(multiplier >= 0 && (lands || multiplier === 0), `row ${at + 1}: ${multiplier}`);
  });
}

/** d + ∇f + Σ λᵢ·aᵢ is left only where the step meets a bound, and there only with the sign that bound can balance. */
function assertBalanced(given: EqualStepCase, { gradient, step }: FirstStep): void {
  shiftedBox(given).forEach(({ lower, upper }, k) => {
    const d = step.d[k] ?? Number.NaN;
    const rowShare = given.rows.reduce((total, row, at) => total + (row[k] ?? 0) * (step.inequalityMultipliers[at] ?? 0), 0);
    const left = d + (gradient[k] ?? Number.NaN) + rowShare;
    const least = Math.abs(d - upper) <= ROUNDING ? -Infinity : -ROUNDING;
    const most = Math.abs(d - lower) <= ROUNDING ? Infinity : ROUNDING;
    assert.ok(left >= least && left <= most, `coordinate ${k + 1}: ${left}`);
  });
}

describe("MINIMIZE where the multipliers are not unique (a documented limit)", () => {
  referenceCases("minimize-equal-step-reference.json", isEqualStepCase).forEach((given) => {
    const restarts = given.remedy === "restart";

    it(`stops short without an error: ${given.formula}`, () => assertBeside(searchedFrom(given, given.start), given.stop, "the first search"));

    if (given.all_rows) it(`stops where the rows and bounds met depend on each other: ${given.formula}`, () => assert.ok(given.held > given.rank));

    it(`takes its first step there with multipliers valid for its subproblem: ${given.formula}`, () => {
      const first = firstStep(given);
      assertBeside(
        given.start.map((entry, k) => entry + (first.step.d[k] ?? 0)),
        given.stop,
        "the first step",
      );
      assertOnHeldRows(given, first);
      assertBalanced(given, first);
    });

    it(`is where scipy ${given.all_rows ? "goes on, its multipliers another choice" : "stops too"}: ${given.formula}`, () => {
      given.scipy_x.forEach((x) => assertBeside(x, given.all_rows ? given.minimum : given.stop, "scipy"));
    });

    it(`${restarts ? "reaches the minimum" : "stays, as scipy does,"} when started from its own answer: ${given.formula}`, () => {
      const expected = restarts ? given.minimum : given.stop;
      assertBeside(searchedFrom(given, searchedFrom(given, given.start)), expected, "the search from its answer");
      given.scipy_from_stop.forEach((x) => assertBeside(x, expected, "scipy from the stop"));
    });

    const remedied = given.remedy !== "none";
    it(`${remedied ? "reaches the minimum" : "stays, for f's steep term,"} when started from its own answer with f scaled up: ${given.formula}`, () =>
      assertBeside(
        searchedFrom(given, searchedFrom(given, given.start), SCALE_UP),
        remedied ? given.minimum : given.stop,
        "the scaled search from its answer",
      ));

    if (!restarts) {
      const scales = given.remedy === "scale";
      it(`${scales ? "reaches the minimum" : "stops short still"} with f scaled up from the start: ${given.formula}`, () =>
        assertBeside(searchedFrom(given, given.start, SCALE_UP), scales ? given.minimum : given.stop, "the search with f scaled up"));
    }
  });
});
