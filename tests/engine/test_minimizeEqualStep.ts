// A documented limit of MINIMIZE's SLSQP: the search stops where a full step leaves f unchanged, though the point is no
// minimum. scipy makes the same stop, but a redundant row can let it escape (fixtures/minimize-equal-step-reference.json,
// from tests/tools/generate_minimize_equal_step_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { field, isNumbers, LOCATION_TOLERANCE, scale, spilled } from "./minimizeConstraintsShared.ts";
import { referenceCases } from "./referenceFixture.ts";

interface EqualStepCase {
  formula: string;
  start: number[];
  redundant: boolean;
  minimum: number[];
  stop: number[];
  scipy_x: number[][];
}

const isEqualStepCase = (value: unknown): value is EqualStepCase => {
  if (typeof value !== "object" || value === null) return false;
  const scipyX = field(value, "scipy_x");
  return (
    typeof field(value, "formula") === "string" &&
    typeof field(value, "redundant") === "boolean" &&
    ["start", "minimum", "stop"].every((key) => isNumbers(field(value, key))) &&
    Array.isArray(scipyX) &&
    scipyX.every(isNumbers)
  );
};

const assertBeside = (x: number[], expected: number[], context: string): void =>
  expected.forEach((value, at) => assert.ok(Math.abs((x[at] ?? Number.NaN) - value) <= LOCATION_TOLERANCE * scale(value), `${context}: ${String(x)}`));

/** MINIMIZE's x from the start given. */
function searchedFrom(given: EqualStepCase, start: number[]): number[] {
  const answer = spilled(given.formula.replace("START", `{${start.join(",")}}`));
  assert.ok(isNumbers(answer), String(answer));
  return answer.slice(0, start.length);
}

describe("MINIMIZE where a full step leaves f unchanged (a documented limit)", () => {
  referenceCases("minimize-equal-step-reference.json", isEqualStepCase).forEach((given) => {
    it(`stops there, and reaches the minimum from its own answer: ${given.formula}`, () => {
      const stopped = searchedFrom(given, given.start);
      assertBeside(stopped, given.stop, "the first search");
      assertBeside(searchedFrom(given, stopped), given.minimum, "the search from its answer");
    });

    it(`is where scipy ${given.redundant ? "goes on, its multipliers another choice" : "stops too"}: ${given.formula}`, () => {
      given.scipy_x.forEach((x) => assertBeside(x, given.redundant ? given.minimum : given.stop, "scipy"));
    });
  });
});
