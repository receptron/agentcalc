// DEVSQ, VAR and STDEV, sample and population, at both ends of the double range against mpmath
// (tests/tools/generate_spread_range_reference.py), and a sample's spread scaled by a power of two with it.
// Rerun the generated check with SPREAD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { populationStdev, populationVariance } from "../../src/engine/functions/analysis-math.ts";
import { squaredDeviations } from "../../src/engine/functions/descriptive-math.ts";
import { marketBeta } from "../../src/engine/functions/risk-metrics-math.ts";
import { sampleStdev, sampleVariance } from "../../src/engine/functions/statistical-math.ts";
import type { SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { doubleStepsBetween } from "./doubleSteps.ts";
import { exactlyTimesPowerOfTwo } from "./exactDyadic.ts";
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

describe("the spread where its plain arithmetic holds", () => {
  it("is main's answer, bit for bit, where the plain squares and their sum are normal doubles", () => {
    // Main compatibility snapshots: on the shifted path the corrected sum takes another branch and moves a unit.
    assert.equal(formulaValue("=STDEV.S(1E146,2E146,8E146)"), 3.7859388972001818e146);
    assert.equal(formulaValue("=STDEV.S(1E-146,2E-146,1.5E-145)"), 7.810249675906655e-146);
  });
});

// Returns this many powers of two below a benchmark near 1E-150: their squares and products fall among the subnormal numbers.
const RETURNS_BELOW_BENCHMARK = -66;

describe("CAPM.BETA where its moments leave the normal range", () => {
  it("shifts both series together, so a series against itself is 1", () => {
    assert.equal(formulaValue("=CAPM.BETA({0,5E-162},{0,5E-162})"), 1);
    assert.equal(formulaValue("=CAPM.BETA({0,3E-162},{0,3E-162})"), 1);
  });

  it("shifts both series where only the returns' squares leave the normal range", () => {
    const benchmark = [0, 1e-150, 3e-150];
    assert.equal(
      marketBeta(
        benchmark.map((value) => value * 2 ** RETURNS_BELOW_BENCHMARK),
        benchmark,
      ),
      2 ** RETURNS_BELOW_BENCHMARK,
    );
  });

  it("answers #DIV/0! for a constant benchmark, at any scale", () => {
    ["=CAPM.BETA({1,2},{3,3})", "=CAPM.BETA({0,3E-162},{3E-162,3E-162})", "=CAPM.BETA({1E308,-1E308},{1E308,1E308})"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#DIV/0!", formula),
    );
  });
});

describe("the risk metrics over a spread below the smallest normal double", () => {
  it("answer as main did, the spread taken by the plain arithmetic", () => {
    assert.equal(answerBeside([0, 1e-320], '=CVAR(A1:A2,0.9999999,"parametric")'), "#DIV/0!");
    assert.equal(answerBeside([0, 1e-320], "=VAR.PARAM(A1:A2,0.95)"), "#DIV/0!");
    assert.equal(answerBeside([0, Number.MIN_VALUE], "=SHARPE(A1:A2)"), "#DIV/0!");
    assert.equal(answerBeside([0, Number.MIN_VALUE], "=VOLATILITY(A1:A2,1E300)"), 0);
  });

  it("take a normal spread, however small", () => {
    const ratio = Number(answerBeside([1e-300, 2e-300], "=SHARPE(A1:A2)"));
    assert.ok(doubleStepsBetween(ratio, 3 / Math.SQRT2) <= MAX_STEPS, String(ratio));
    assert.equal(answerBeside([1e-300, 2e-300], "=VOLATILITY(A1:A2,1)"), answerBeside([1e-300, 2e-300], "=STDEV.S(A1:A2)"));
  });
});

const SEED = Number(process.env["SPREAD_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const MAX_SIZE = 20;
// Values within ±2^VALUE_EXPONENT; shifted by 2^k for k within these, their square roots stay normal numbers.
const VALUE_EXPONENT = 3;
const LOWEST_SHIFT = -990;
const HIGHEST_SHIFT = 1015;
// Shifted by 2^k with k at or past these, the plain squares overflow or fall among the subnormal numbers.
const OVERFLOWING_SHIFT = 600;
const UNDERFLOWING_SHIFT = -560;
const SMALLEST_NORMAL = 2 ** -1022;
// Each path is within a unit of the exact spread, so two paths are within two units of each other.
const MAX_STEPS_BETWEEN_PATHS = 2;

const sampleOf = (random: Random): number[] =>
  Array.from({ length: 2 + Math.floor(random() * (MAX_SIZE - 1)) }, () => (random() * 2 - 1) * 2 ** VALUE_EXPONENT);
const shiftBetween = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
const outsidePlainShift = (random: Random): number =>
  random() < 1 / 2 ? shiftBetween(random, OVERFLOWING_SHIFT, HIGHEST_SHIFT) : shiftBetween(random, LOWEST_SHIFT, UNDERFLOWING_SHIFT);
const timesTwoTo = (values: readonly number[], shift: number): number[] => values.map((value) => value * 2 ** shift);

describe("a sample shifted by a power of two", () => {
  it(`shifts STDEV.S and STDEV.P by the same power wherever the plain squares leave the range (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const [values, first, second] = [sampleOf(random), outsidePlainShift(random), outsidePlainShift(random)];
      [sampleStdev, populationStdev].forEach((spread) => {
        const expected = exactlyTimesPowerOfTwo(Number(spread(timesTwoTo(values, first))), second - first);
        if (!(expected >= SMALLEST_NORMAL && Number.isFinite(expected))) return;
        assert.equal(spread(timesTwoTo(values, second)), expected, `seed ${SEED}: ${values.join(",")} at 2^${first} and 2^${second}`);
      });
    });
  });

  it(`stays within two units of the unshifted spread at any shift (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const [values, shift] = [sampleOf(random), shiftBetween(random, LOWEST_SHIFT, HIGHEST_SHIFT)];
      [sampleStdev, populationStdev].forEach((spread) => {
        const expected = Number(spread(values)) * 2 ** shift;
        if (expected < SMALLEST_NORMAL) return;
        const steps = doubleStepsBetween(Number(spread(timesTwoTo(values, shift))), expected);
        assert.ok(steps <= MAX_STEPS_BETWEEN_PATHS, `seed ${SEED}: ${values.join(",")} shifted by 2^${shift}: ${steps} steps`);
      });
    });
  });
});
