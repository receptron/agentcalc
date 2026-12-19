// DEVSQ, VAR and STDEV, sample and population, at both ends of the double range against mpmath
// (tests/tools/generate_spread_range_reference.py), and a sample's spread scaled by a power of two with it.
// Rerun the generated check with SPREAD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { populationStdev, populationVariance } from "../../src/engine/functions/analysis-math.ts";
import { squaredDeviations } from "../../src/engine/functions/descriptive-math.ts";
import { sampleStdev, sampleVariance } from "../../src/engine/functions/statistical-math.ts";
import type { SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { doubleStepsBetween } from "./doubleSteps.ts";
import { answerBeside, formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const REFERENCE_KEYS = ["devsq", "varS", "varP", "stdevS", "stdevP"] as const;
type ReferenceKey = (typeof REFERENCE_KEYS)[number];
type ReferenceCase = { values: number[] } & Record<ReferenceKey, number | null>;

const SPREADS: Record<ReferenceKey, (values: number[]) => number | SpreadsheetError> = {
  devsq: squaredDeviations,
  varS: sampleVariance,
  varP: populationVariance,
  stdevS: sampleStdev,
  stdevP: populationStdev,
};

// Each step of the spread rounds once more than mpmath's single rounding.
const MAX_STEPS = 1;

const isNumberOrNull = (value: unknown): boolean => value === null || typeof value === "number";
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray(Reflect.get(value, "values")) &&
  REFERENCE_KEYS.every((key) => isNumberOrNull(Reflect.get(value, key)));

const CASES = referenceCases("spread-range-reference.json", isReferenceCase);

/** The fixture's answer as the engine's number: past the largest double, Infinity. */
const expectedOf = (reference: number | null): number => reference ?? Number.POSITIVE_INFINITY;

const caseFor = (values: readonly number[]): ReferenceCase => {
  const found = CASES.find((reference) => reference.values.length === values.length && reference.values.every((value, at) => Object.is(value, values[at])));
  assert.ok(found, `no reference for ${values.join(",")}`);
  return found;
};

describe("the spread at both ends of the double range", () => {
  it("answers the issue's STDEV.S calls within a unit of mpmath, each value in a cell", () => {
    const issueCases = CASES.slice(0, 3);
    issueCases.forEach(({ values, stdevS }) => {
      const answer = Number(answerBeside(values, `=STDEV.S(A1:A${values.length})`));
      assert.ok(doubleStepsBetween(answer, expectedOf(stdevS)) <= MAX_STEPS, `${values.join(",")}: ${answer}`);
    });
  });

  it("reads a written 1.0000000000000002 as 1, as Excel reads past 15 digits, so its spread with 1 is 0", () => {
    assert.equal(formulaValue("=STDEV.S(1,1.0000000000000002)"), 0);
  });

  it("answers STDEVA and STDEVPA as STDEV.S and STDEV.P, where the variance itself underflows", () => {
    const { values, stdevS, stdevP } = caseFor([1e-200, 2e-200]);
    assert.ok(doubleStepsBetween(Number(answerBeside(values, "=STDEVA(A1:A2)")), expectedOf(stdevS)) <= MAX_STEPS);
    assert.ok(doubleStepsBetween(Number(answerBeside(values, "=STDEVPA(A1:A2)")), expectedOf(stdevP)) <= MAX_STEPS);
  });

  it("answers every generated case within a unit of mpmath", () => {
    CASES.forEach((reference) =>
      REFERENCE_KEYS.forEach((key) => {
        const answer = SPREADS[key]([...reference.values]);
        assert.equal(typeof answer, "number", `${key} of ${reference.values.join(",")}`);
        const steps = doubleStepsBetween(Number(answer), expectedOf(reference[key]));
        assert.ok(steps <= MAX_STEPS, `${key} of ${reference.values.join(",")}: ${String(answer)}, ${steps} steps`);
      }),
    );
  });
});

const SEED = Number(process.env["SPREAD_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const MAX_SIZE = 20;
// Values within ±2^VALUE_EXPONENT; shifted by 2^k for k within these, their square roots stay normal numbers.
const VALUE_EXPONENT = 3;
const LOWEST_SHIFT = -990;
const HIGHEST_SHIFT = 1015;
const SMALLEST_NORMAL = 2 ** -1022;

const sampleOf = (random: Random): number[] =>
  Array.from({ length: 2 + Math.floor(random() * (MAX_SIZE - 1)) }, () => (random() * 2 - 1) * 2 ** VALUE_EXPONENT);
const shiftOf = (random: Random): number => LOWEST_SHIFT + Math.floor(random() * (HIGHEST_SHIFT - LOWEST_SHIFT + 1));

describe("a sample shifted by a power of two", () => {
  it(`shifts STDEV.S and STDEV.P by the same power, where the answer stays a normal number (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const [values, shift] = [sampleOf(random), shiftOf(random)];
      const shifted = values.map((value) => value * 2 ** shift);
      [sampleStdev, populationStdev].forEach((spread) => {
        const expected = Number(spread(values)) * 2 ** shift;
        if (expected < SMALLEST_NORMAL) return;
        assert.equal(spread(shifted), expected, `seed ${SEED}: ${values.join(",")} shifted by 2^${shift}`);
      });
    });
  });
});
