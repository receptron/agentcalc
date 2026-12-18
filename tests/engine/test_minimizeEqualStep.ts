// A documented limit of MINIMIZE's SLSQP: where more rows meet at a step than are independent there, its multipliers are
// a choice, and MINIMIZE can take another path than scipy and stop at a point that is no minimum. scipy stops there too
// without the extra rows (fixtures/minimize-equal-step-reference.json, from tests/tools/generate_minimize_equal_step_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { field, isNumbers, LOCATION_TOLERANCE, scale, spilled } from "./minimizeConstraintsShared.ts";
import { referenceCases } from "./referenceFixture.ts";

interface EqualStepCase {
  formula: string;
  start: number[];
  all_rows: boolean;
  minimum: number[];
  stop: number[];
  remedy: string;
  scipy_x: number[][];
  scipy_from_stop: number[][];
}

const isAnswers = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);

const isEqualStepCase = (value: unknown): value is EqualStepCase => {
  if (typeof value !== "object" || value === null) return false;
  return (
    typeof field(value, "formula") === "string" &&
    typeof field(value, "all_rows") === "boolean" &&
    ["restart", "scale", "both"].some((remedy) => remedy === field(value, "remedy")) &&
    ["start", "minimum", "stop"].every((key) => isNumbers(field(value, key))) &&
    ["scipy_x", "scipy_from_stop"].every((key) => isAnswers(field(value, key)))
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

describe("MINIMIZE where the multipliers are not unique (a documented limit)", () => {
  referenceCases("minimize-equal-step-reference.json", isEqualStepCase).forEach((given) => {
    const restarts = given.remedy === "restart";

    it(`stops short without an error: ${given.formula}`, () => assertBeside(searchedFrom(given, given.start), given.stop, "the first search"));

    it(`is where scipy ${given.all_rows ? "goes on, its multipliers another choice" : "stops too"}: ${given.formula}`, () => {
      given.scipy_x.forEach((x) => assertBeside(x, given.all_rows ? given.minimum : given.stop, "scipy"));
    });

    it(`${restarts ? "reaches the minimum" : "stays, as scipy does,"} when started from its own answer: ${given.formula}`, () => {
      const expected = restarts ? given.minimum : given.stop;
      assertBeside(searchedFrom(given, searchedFrom(given, given.start)), expected, "the search from its answer");
      given.scipy_from_stop.forEach((x) => assertBeside(x, expected, "scipy from the stop"));
    });

    it(`reaches the minimum when started from its own answer with f scaled up: ${given.formula}`, () =>
      assertBeside(searchedFrom(given, searchedFrom(given, given.start), SCALE_UP), given.minimum, "the scaled search from its answer"));

    if (!restarts) {
      const scales = given.remedy === "scale";
      it(`${scales ? "reaches the minimum" : "stops short still"} with f scaled up from the start: ${given.formula}`, () =>
        assertBeside(searchedFrom(given, given.start, SCALE_UP), scales ? given.minimum : given.stop, "the search with f scaled up"));
    }
  });
});
