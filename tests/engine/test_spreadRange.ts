// DEVSQ, VAR and STDEV, sample and population, at both ends of the double range against exact Fractions
// (tests/tools/generate_spread_range_reference.py): the library's arithmetic while its sum of squares holds,
// exact past it. Rerun the generated check with SPREAD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sumOfSquaredDeviations } from "../../src/engine/functions/analysis-math.ts";
import { plainSumHolds } from "../../src/engine/functions/rangeSafeSpread.ts";
import { sampleSquaredDeviations } from "../../src/engine/functions/statistical-math.ts";
import {
  worksheetPopulationStdev,
  worksheetPopulationVariance,
  worksheetSampleStdev,
  worksheetSampleVariance,
  worksheetSquaredDeviations,
} from "../../src/engine/functions/worksheet-spread-math.ts";
import type { SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { doubleStepsBetween } from "./doubleSteps.ts";
import { exactlyTimesPowerOfTwo } from "./exactDyadic.ts";
import { answerBeside, formulaValue, valueBelow } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const REFERENCE_KEYS = ["devsq", "varS", "varP", "stdevS", "stdevP"] as const;
type ReferenceKey = (typeof REFERENCE_KEYS)[number];
type ReferenceCase = { values: number[] } & Record<ReferenceKey, number | null>;

const SPREADS: Record<ReferenceKey, (values: number[]) => number | SpreadsheetError> = {
  devsq: worksheetSquaredDeviations,
  varS: worksheetSampleVariance,
  varP: worksheetPopulationVariance,
  stdevS: worksheetSampleStdev,
  stdevP: worksheetPopulationStdev,
};

/** The squared deviations each spread sums in doubles, which decide its path. */
const PLAIN_SUMS: Record<ReferenceKey, (values: number[]) => number> = {
  devsq: sumOfSquaredDeviations,
  varS: sampleSquaredDeviations,
  varP: sumOfSquaredDeviations,
  stdevS: sampleSquaredDeviations,
  stdevP: sumOfSquaredDeviations,
};

// The plain arithmetic rounds the deviations, their squares and the root; on these samples it lands within a unit.
const MAX_STEPS = 1;
const SMALLEST_NORMAL = 2 ** -1022;

const isNumberOrNull = (value: unknown): boolean => value === null || typeof value === "number";
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray(Reflect.get(value, "values")) &&
  REFERENCE_KEYS.every((key) => isNumberOrNull(Reflect.get(value, key)));

const CASES = referenceCases("spread-range-reference.json", isReferenceCase);

/** The fixture's answer as the engine's number: past the largest double, Infinity. */
const expectedOf = (reference: number | null): number => reference ?? Number.POSITIVE_INFINITY;

const takesExactPath = (key: ReferenceKey, values: number[]): boolean => !plainSumHolds(PLAIN_SUMS[key](values), values.length);

/** Checks `answer` against the fixture: exactly on the exact path, within MAX_STEPS on the plain one. */
function assertAnswers(key: ReferenceKey, values: number[], answer: unknown, reference: number | null): void {
  const label = `${key} of ${values.join(",")}: ${String(answer)}`;
  assert.equal(typeof answer, "number", label);
  if (takesExactPath(key, values)) assert.equal(answer, expectedOf(reference), label);
  else assert.ok(doubleStepsBetween(Number(answer), expectedOf(reference)) <= MAX_STEPS, label);
}

const caseFor = (values: readonly number[]): ReferenceCase => {
  const found = CASES.find((reference) => reference.values.length === values.length && reference.values.every((value, at) => Object.is(value, values[at])));
  assert.ok(found, `no reference for ${values.join(",")}`);
  return found;
};

// Codex's samples whose shifted, compensated sums lost steps: they lead the generated cases after the hand-picked ones.
const HAND_PICKED_CASES = 25;
const CANCELLING_CASES = 10;

describe("the spread at both ends of the double range", () => {
  it("answers the issue's STDEV.S calls, each value in a cell", () => {
    CASES.slice(0, 3).forEach(({ values, stdevS }) => assertAnswers("stdevS", values, answerBeside(values, `=STDEV.S(A1:A${values.length})`), stdevS));
  });

  it("reads a written 1.0000000000000002 as 1, as Excel reads past 15 digits, so its spread with 1 is 0", () => {
    assert.equal(formulaValue("=STDEV.S(1,1.0000000000000002)"), 0);
  });

  it("answers STDEVA and STDEVPA as STDEV.S and STDEV.P, where the variance itself underflows", () => {
    const { values, stdevS, stdevP } = caseFor([1e-200, 2e-200]);
    assert.equal(answerBeside(values, "=STDEVA(A1:A2)"), stdevS);
    assert.equal(answerBeside(values, "=STDEVPA(A1:A2)"), stdevP);
  });

  it("answers every worksheet spread by its exact path, the D forms included", () => {
    const reference = caseFor([1e-160, 3e-160]);
    const names: [ReferenceKey, string[]][] = [
      ["devsq", ["DEVSQ"]],
      ["varS", ["VAR", "VAR.S", "VARA"]],
      ["varP", ["VARP", "VAR.P", "VARPA"]],
      ["stdevS", ["STDEV", "STDEV.S", "STDEVA"]],
      ["stdevP", ["STDEVP", "STDEV.P", "STDEVPA"]],
    ];
    const database: Partial<Record<ReferenceKey, string>> = { varS: "DVAR", varP: "DVARP", stdevS: "DSTDEV", stdevP: "DSTDEVP" };
    names.forEach(([key, functions]) => {
      functions.forEach((name) => assert.equal(answerBeside(reference.values, `=${name}(A1:A2)`), reference[key], name));
      const dName = database[key];
      if (dName === undefined) return;
      const rows = [
        ["x", "x"],
        [1e-160, ">0"],
        [3e-160, ""],
      ];
      assert.equal(valueBelow(rows, `=${dName}(A1:A3,"x",B1:B2)`), reference[key], dName);
    });
  });

  it("answers every generated case: exactly past the plain range, within a unit inside it", () => {
    CASES.forEach((reference) => REFERENCE_KEYS.forEach((key) => assertAnswers(key, reference.values, SPREADS[key]([...reference.values]), reference[key])));
  });

  it("answers the samples that cancel inside a shifted sum exactly, in either order", () => {
    const cancelling = CASES.slice(HAND_PICKED_CASES, HAND_PICKED_CASES + CANCELLING_CASES);
    assert.equal(cancelling.length, CANCELLING_CASES);
    cancelling.forEach((reference) =>
      REFERENCE_KEYS.forEach((key) => {
        assert.ok(takesExactPath(key, reference.values), `${key} of a ${reference.values.length}-value sample`);
        assert.equal(SPREADS[key]([...reference.values]), expectedOf(reference[key]), `${key} of a ${reference.values.length}-value sample`);
      }),
    );
  });
});

describe("which path a spread takes", () => {
  it("keeps a plain sum from a normal double per value up to the largest double, both ends included", () => {
    [2, 3, 237].forEach((count) => {
      assert.equal(plainSumHolds(count * SMALLEST_NORMAL, count), true, `${count} at the lower end`);
      assert.equal(plainSumHolds(count * SMALLEST_NORMAL * (1 - 2 ** -52), count), false, `${count} below the lower end`);
    });
    assert.equal(plainSumHolds(Number.MAX_VALUE, 2), true);
    [Number.POSITIVE_INFINITY, Number.NaN, 0].forEach((sum) => assert.equal(plainSumHolds(sum, 2), false, String(sum)));
  });

  it("takes the plain path for the pair ±2^-511, whose squared deviations are a normal double per value", () => {
    const values = [2 ** -511, -(2 ** -511)];
    assert.equal(sampleSquaredDeviations(values), 2 * SMALLEST_NORMAL);
    assert.equal(takesExactPath("stdevS", values), false);
    assert.equal(takesExactPath("stdevS", [2 ** -511 * (1 - 2 ** -52), -(2 ** -511) * (1 - 2 ** -52)]), true);
  });
});

describe("a sample whose plain sum of squares is 0", () => {
  it("is 0 when every value is the same, at any scale", () => {
    [Array.from({ length: 50_000 }, () => 1.1), [Number.MIN_VALUE, Number.MIN_VALUE], [1e308, 1e308, 1e308]].forEach((values) => {
      assert.equal(worksheetSampleStdev(values), 0);
      assert.equal(worksheetPopulationVariance(values), 0);
    });
  });

  it("is worked exactly when the values differ but their squared deviations underflowed", () => {
    assert.equal(sampleSquaredDeviations([0, Number.MIN_VALUE]), 0);
    assert.equal(worksheetSampleStdev([0, Number.MIN_VALUE]), Number.MIN_VALUE);
  });
});

describe("the spread where its plain arithmetic holds", () => {
  it("is main's answer, bit for bit, where the plain squares and their sum are normal doubles", () => {
    assert.equal(formulaValue("=STDEV.S(1E146,2E146,8E146)"), 3.7859388972001818e146);
    assert.equal(formulaValue("=STDEV.S(1E-146,2E-146,1.5E-145)"), 7.810249675906655e-146);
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
// The plain path is within a unit of the exact spread for these samples and the exact path rounds once.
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
      [worksheetSampleStdev, worksheetPopulationStdev].forEach((spread) => {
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
      [worksheetSampleStdev, worksheetPopulationStdev].forEach((spread) => {
        const expected = Number(spread(values)) * 2 ** shift;
        if (expected < SMALLEST_NORMAL) return;
        const steps = doubleStepsBetween(Number(spread(timesTwoTo(values, shift))), expected);
        assert.ok(steps <= MAX_STEPS_BETWEEN_PATHS, `seed ${SEED}: ${values.join(",")} shifted by 2^${shift}: ${steps} steps`);
      });
    });
  });
});
