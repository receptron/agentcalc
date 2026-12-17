// The log upper bounds that let a studentized-range tail certain to round to 0 skip its second integration. A bound
// must never be below the tail: checked against the integrated tail over generated widths, groups and degrees of
// freedom, and against the subnormal reference values.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { log1pSquare, logRangeTailBound, logStudentizedTailBound, roundsToZero } from "../../src/engine/functions/studentized-range-bounds.ts";
import { rangeUpperTail, studentizedRangeUpperAtRootTwo } from "../../src/engine/functions/studentized-range-math.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

const SEED = 4747;
const MULTIPLIER = 1103515245;
const INCREMENT = 12345;
const MODULUS = 2 ** 31;
const DRAWS = 40;
const MAX_WIDTH = 40;
const MAX_GROUPS = 8;
const DEGREES = [1, 2, 5, 30];
const MAX_T_DIGITS = 8;
// The integrated tail carries a relative error far below this.
const SLACK = 1e-6;
const SKIPPED_PASS_LIMIT_MS = 10_000;

const draws = (count: number): number[] => {
  const values: number[] = [];
  Array.from({ length: count }).reduce<number>((state) => {
    const next = (state * MULTIPLIER + INCREMENT) % MODULUS;
    values.push(next / MODULUS);
    return next;
  }, SEED);
  return values;
};

const atMost = (tail: number, logBound: number, label: string): void =>
  assert.ok(tail <= Math.exp(logBound) * (1 + SLACK), `${label}: ${tail} > e^${logBound}`);

const isReference = (value: unknown): value is { kind: string; k: number; df: number | null; x: number; expected: number } =>
  isObject(value) && typeof Reflect.get(value, "x") === "number" && typeof Reflect.get(value, "expected") === "number";

describe("the studentized range's tail bounds", () => {
  it("lie above the range's tail", () => {
    const values = draws(2 * DRAWS);
    Array.from({ length: DRAWS }, (_, index) => index).forEach((index) => {
      const w = (values[2 * index] ?? 0) * MAX_WIDTH;
      const k = 2 + Math.floor((values[2 * index + 1] ?? 0) * (MAX_GROUPS - 1));
      atMost(rangeUpperTail(w, k), logRangeTailBound(w, k), `w ${w} k ${k}`);
    });
  });

  it("lie above the studentized tail", () => {
    const values = draws(2 * DRAWS);
    DEGREES.forEach((df) =>
      values.slice(0, DRAWS / 2).forEach((draw, index) => {
        const t = 10 ** (draw * MAX_T_DIGITS - 1);
        const k = 2 + (index % (MAX_GROUPS - 1));
        atMost(studentizedRangeUpperAtRootTwo(t, k, df), logStudentizedTailBound(t, k, df), `t ${t} k ${k} df ${df}`);
      }),
    );
  });

  it("never mark a represented reference tail as rounding to 0", () => {
    referenceCases("studentized-range-subnormal-reference.json", isReference).forEach(({ kind, k, df, x, expected }) => {
      const logBound = kind === "range" ? logRangeTailBound(x, k) : logStudentizedTailBound(x, k, df ?? Infinity);
      assert.ok(expected > 0 && !roundsToZero(logBound), `${kind} k ${k} df ${df} at ${x}`);
    });
  });

  it("round to 0 only a nat below half the smallest subnormal", () => {
    const half = Math.log(Number.MIN_VALUE) - Math.LN2;
    assert.equal(roundsToZero(Math.log(Number.MIN_VALUE)), false);
    assert.equal(roundsToZero(half - 0.5), false);
    assert.equal(roundsToZero(half - 1.5), true);
    assert.equal(roundsToZero(-Infinity), true);
    assert.equal(roundsToZero(Number.NaN), false);
  });

  it("take ln(1 + u²) finite for every finite u", () => {
    [0, 1e-200, 0.5, 1, 3, 1e10].forEach((u) => assert.ok(Math.abs(log1pSquare(u) - Math.log1p(u * u)) <= 1e-15 * Math.max(1, Math.log1p(u * u)), `${u}`));
    assert.equal(log1pSquare(-3), log1pSquare(3));
    assert.ok(Math.abs(log1pSquare(1e200) - 2 * Math.log(1e200)) < 1e-12);
    assert.equal(logStudentizedTailBound(1e200, 2, 1) > Math.log(Number.MIN_VALUE), true);
  });

  // The second pass here takes tens of seconds; the bound answers in a small fraction of this limit.
  it("answer 0 quickly where the tail is far below the smallest subnormal", () => {
    const start_ms = performance.now();
    assert.equal(studentizedRangeUpperAtRootTwo(1e195, 2, 2), 0);
    assert.equal(rangeUpperTail(Math.sqrt(3552), 2), 0);
    assert.ok(performance.now() - start_ms < SKIPPED_PASS_LIMIT_MS, `${performance.now() - start_ms} ms`);
  });
});
