// The studentized range's upper tail in the subnormal range, where the integrands' pieces used to underflow and a
// representable tail came out 0. A case whose true tail is clear of a halfway point (marked exact) must be the
// correctly rounded value; one near a halfway point may round either way, within a unit and the relative tolerance.
// The reference values are mpmath's (fixtures/studentized-range-subnormal-reference.json, from
// tests/tools/generate_studentized_range_subnormal_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rangeUpperTail, studentizedRangeUpper, studentizedRangeUpperAtRootTwo } from "../../src/engine/functions/studentized-range-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

interface SubnormalCase {
  kind: "range" | "studentized";
  k: number;
  df: number | null;
  x: number;
  expected: number;
  exact: boolean;
}

const isSubnormalCase = (value: unknown): value is SubnormalCase =>
  isObject(value) &&
  ["range", "studentized"].includes(String(Reflect.get(value, "kind"))) &&
  ["k", "x", "expected"].every((key) => typeof Reflect.get(value, key) === "number") &&
  (typeof Reflect.get(value, "df") === "number" || Reflect.get(value, "df") === null) &&
  typeof Reflect.get(value, "exact") === "boolean";

// The relative error each integral is asked for, with room for its rounding.
const RELATIVE_TOLERANCE = { range: 1e-12, studentized: 1e-9 };
const SMALLEST_SUBNORMAL = Number.MIN_VALUE;

const unitsApart = (answer: number, expected: number): number => Math.abs(answer - expected) / SMALLEST_SUBNORMAL;

const tailOf = ({ kind, k, df, x }: SubnormalCase): number => (kind === "range" ? rangeUpperTail(x, k) : studentizedRangeUpperAtRootTwo(x, k, df ?? Infinity));

const answerOf = (formula: string): unknown =>
  spilledBeside(formula, [[""]])
    .at(-1)
    ?.at(-1);

describe("the studentized range's upper tail in the subnormal range", () => {
  referenceCases("studentized-range-subnormal-reference.json", isSubnormalCase).forEach((reference) => {
    const { kind, k, df, x, expected, exact } = reference;
    it(`${kind} k ${k}${df === null ? "" : ` df ${df}`} at ${x} is ${exact ? "" : "about "}${expected}`, () => {
      const allowed = exact ? 0 : 1 + RELATIVE_TOLERANCE[kind] * (expected / SMALLEST_SUBNORMAL);
      const answer = tailOf(reference);
      assert.ok(unitsApart(answer, expected) <= allowed, `${answer}`);
    });
  });

  it("answers the same through q as through q / √2", () => {
    [
      [1e160, 2],
      [3e60, 5],
    ].forEach(([t = 0, df = 0]) => assert.equal(studentizedRangeUpper(Math.SQRT2 * t, 2, df), studentizedRangeUpperAtRootTwo(t, 2, df), `t ${t}`));
  });

  it("gives NEMENYI.TEST and GAMESHOWELL.TEST the smallest subnormal p, not 0", () => {
    assert.equal(answerOf("=NEMENYI.TEST(SEQUENCE(1481, 1, 1, 0), SEQUENCE(1481, 1, 2, 0))"), SMALLEST_SUBNORMAL);
    assert.equal(answerOf("=GAMESHOWELL.TEST({0;0;3}, {4.5E161;4.5E161})"), SMALLEST_SUBNORMAL);
  });
});
