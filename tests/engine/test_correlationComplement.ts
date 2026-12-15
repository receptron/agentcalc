// 1 − r² worked exactly on the doubles read, for correlations within rounding of ±1, where 1 − r² formed from
// r is 0 and CORREL.TEST's p and CORREL.CI's bound with it. Checked against exact arithmetic
// (tests/tools/generate_correlation_complement_reference.py, Python fractions and mpmath), the issue's examples,
// and generated data. Generated cases print their seed; rerun one with CORRELATION_COMPLEMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import {
  correlationComplement,
  ratioLogarithm,
  roundedRatio,
  roundedRootRatio,
  sharperComplement,
} from "../../src/engine/functions/correlation-complement-math.ts";
import { correlation } from "../../src/engine/functions/analysis-math.ts";
import { correlationTail } from "../../src/engine/functions/correlation-tests-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The p of an exact 1 − r² carries only the incomplete beta's own error.
const P_TOLERANCE = 1e-12;
const ABSOLUTE_FLOOR = Number.MIN_VALUE;
const BOUND_TOLERANCE = 1e-12;
// ln of a ratio below the doubles comes from a 64-bit quotient less a multiple of ln 2, each rounded.
const LOGARITHM_TOLERANCE = 1e-14;

interface TestCase {
  x: number[];
  y: number[];
  complement: number;
  magnitude: number;
  p: number;
}
interface IntervalCase {
  x: number[];
  y: number[];
  confidence: number;
  alternative: string;
  bounds: number[];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isNumbers = (value: unknown): boolean => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const hasNumbers = (value: object, keys: readonly string[]): boolean => keys.every((key) => typeof Reflect.get(value, key) === "number");
const hasColumns = (value: object, keys: readonly string[]): boolean => keys.every((key) => isNumbers(Reflect.get(value, key)));
const isKind = (value: unknown, kind: string): value is object => isObject(value) && Reflect.get(value, "kind") === kind;
const isTestCase = (value: unknown): value is TestCase =>
  isKind(value, "test") && hasColumns(value, ["x", "y"]) && hasNumbers(value, ["complement", "magnitude", "p"]);
const isIntervalCase = (value: unknown): value is IntervalCase =>
  isKind(value, "interval") &&
  hasColumns(value, ["x", "y", "bounds"]) &&
  hasNumbers(value, ["confidence"]) &&
  typeof Reflect.get(value, "alternative") === "string";
const isReferenceCase = (value: unknown): value is TestCase | IntervalCase => isTestCase(value) || isIntervalCase(value);

const referenceCaseList = referenceCases("correlation-complement-reference.json", isReferenceCase);
const testCases = referenceCaseList.filter(isTestCase);
const intervalCases = referenceCaseList.filter(isIntervalCase);

const rowsOf = (columns: readonly (readonly number[])[]): number[][] => (columns[0] ?? []).map((_, row) => columns.map((column) => column[row] ?? 0));
const correlationTest = ({ x, y }: { x: readonly number[]; y: readonly number[] }): CellValue =>
  valuesOf([`=CORREL.TEST(A1:A${x.length},B1:B${x.length})`], [[...x], [...y]])[0] ?? null;
const intervalRow = ({ x, y, confidence, alternative }: IntervalCase): CellValue[] =>
  spilledBeside(`=CORREL.CI(A1:A${x.length},B1:B${x.length},${confidence},"${alternative}")`, rowsOf([x, y]))[0] ?? [];
/** 1 − r² rounded, or the error. */
const complementValue = (pairs: { ys: readonly number[]; xs: readonly number[] }): number | SpreadsheetError => {
  const complement = correlationComplement({ ys: [...pairs.ys], xs: [...pairs.xs] });
  return isSpreadsheetErrorValue(complement) ? complement : complement.value;
};
const isCloseTo = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + ABSOLUTE_FLOOR;

describe("correlations within rounding of ±1, against exact arithmetic", () => {
  it("1 − r² is the exact one rounded once", () => {
    testCases.forEach(({ x, y, complement }, index) => assert.equal(complementValue({ ys: x, xs: y }), complement, `case ${index}`));
  });
  it("|r| is the exact one rounded once", () => {
    testCases.forEach(({ x, y, magnitude }, index) => {
      const complement = correlationComplement({ ys: x, xs: y });
      assert.ok(
        !isSpreadsheetErrorValue(complement) && complement.magnitude === magnitude,
        `case ${index}: ${JSON.stringify(complement)} against ${magnitude}`,
      );
    });
  });
  it("answers CORREL.TEST's p", () => {
    testCases.forEach((testCase, index) => {
      const p = correlationTest(testCase);
      assert.ok(isCloseTo(p, testCase.p, P_TOLERANCE), `case ${index}: ${String(p)} against ${testCase.p}`);
    });
  });
  it("answers CORREL.CI's bounds, mid-range ones included", () => {
    intervalCases.forEach((intervalCase, index) => {
      const row = intervalRow(intervalCase);
      intervalCase.bounds.forEach((bound, side) => {
        const actual = row[side];
        assert.ok(typeof actual === "number" && Math.abs(actual - bound) <= BOUND_TOLERANCE, `case ${index} side ${side}: ${String(actual)} against ${bound}`);
      });
    });
  });
});

describe("the issue's examples", () => {
  it("CORREL.TEST of a correlation that rounds to 1 is not 0", () => {
    const [p] = valuesOf(["=CORREL.TEST({1;-1;0;0},{1;-1;1.4E-8;-1.4E-8})"]);
    assert.ok(typeof p === "number" && p > 0, String(p));
  });
  it("CORREL.CI of data in an exact ratio reaches 1 at any confidence", () => {
    const [row] = spilledBeside(
      '=CORREL.CI(A1:A4,B1:B4,1E-100,"less")',
      rowsOf([
        [96, -96, 25, -25],
        [96e9, -96e9, 25e9, -25e9],
      ]),
    );
    assert.deepEqual(row?.slice(0, 2), [-1, 1]);
  });
});

describe("CORREL.CI placed from the exact 1 − r²", () => {
  it("leaves a bound with no reach exactly at r, which rounds to 1 here as CORREL does", () => {
    const columns = [
      [1, -1, 0, 0],
      [1, -1, 1e-8, -1e-8],
    ];
    assert.deepEqual(valuesOf(["=CORREL(A1:A4,B1:B4)"], columns), [1]);
    assert.deepEqual(spilledBeside('=CORREL.CI(A1:A4,B1:B4,0.5,"less")', rowsOf(columns))[0]?.slice(0, 2), [-1, 1]);
  });
  it("leaves a bound with no reach at an r that rounds exactly, 3/5", () => {
    const columns = [
      [1, -1, 0, 0],
      [3, -3, 4, -4],
    ];
    assert.deepEqual(spilledBeside('=CORREL.CI(A1:A4,B1:B4,0.5,"less")', rowsOf(columns))[0]?.slice(0, 2), [-1, 0.6]);
    assert.deepEqual(spilledBeside('=CORREL.CI(A1:A4,B1:B4,0.5,"greater")', rowsOf(columns))[0]?.slice(0, 2), [0.6, 1]);
  });
});

describe("1 − r² worked exactly, directly", () => {
  it("is #DIV/0! for fewer than two pairs, a side that never varies, or a value that is not finite", () => {
    [
      { ys: [], xs: [] },
      { ys: [1], xs: [2] },
      { ys: [3, 3, 3], xs: [1, 2, 3] },
      { ys: [1, 2, 3], xs: [5, 5, 5] },
      { ys: [1, 2, Number.POSITIVE_INFINITY], xs: [1, 2, 3] },
      { ys: [1, 2, 3], xs: [1, Number.NaN, 3] },
    ].forEach((pairs) => assert.equal(complementValue(pairs), DIV_ZERO_ERROR, JSON.stringify(pairs)));
  });
  it("is 0 for data in an exact ratio, 1 for uncorrelated data, and the same either way round", () => {
    assert.equal(complementValue({ ys: [78725, 17854, 49531, 23136].map((value) => value * 1e9), xs: [78725, 17854, 49531, 23136] }), 0);
    assert.equal(complementValue({ ys: [1, -1, 1, -1], xs: [1, 1, -1, -1] }), 1);
    assert.equal(complementValue({ ys: [1, 2, 4, 3], xs: [2, 1, 3, 5] }), complementValue({ ys: [2, 1, 3, 5], xs: [1, 2, 4, 3] }));
  });
  it("keeps its digits at the ends of the number range and over many pairs", () => {
    assert.equal(complementValue({ ys: [1e300, 2e300, 3e300], xs: [1e-300, 2e-300, 4e-300] }), 1 / 28);
    assert.equal(complementValue({ ys: [1, 2, 4], xs: [5e-324, 1e-323, 2e-323] }), 0);
    const repeats = 2000;
    const xs = Array.from({ length: repeats }, () => [1, 1, -1, -1]).flat();
    const ys = Array.from({ length: repeats }, () => [1.75, 0.25, -0.25, -1.75]).flat();
    assert.equal(complementValue({ ys, xs }), 0.36);
  });
  it("keeps the logarithm of a 1 − r² below the doubles", () => {
    const small = 1e-200;
    const complement = correlationComplement({ ys: [1, -1, 0], xs: [1, -1, small] });
    assert.ok(!isSpreadsheetErrorValue(complement) && complement.value === 0, JSON.stringify(complement));
    const expected = 2 * Math.log(small) - Math.log(3);
    assert.ok(Math.abs(complement.logarithm - expected) <= LOGARITHM_TOLERANCE * Math.abs(expected), `${complement.logarithm} against ${expected}`);
    assert.equal(ratioLogarithm(0n, 5n), Number.NEGATIVE_INFINITY);
    const tiny = -2000 * Math.LN2;
    assert.ok(Math.abs(ratioLogarithm(1n, 2n ** 2000n) - tiny) <= LOGARITHM_TOLERANCE * -tiny);
  });
});

describe("the ratio, its logarithm and its root, rounded once", () => {
  it("rounds its ratio once, a remainder past a tie included", () => {
    const [tieAbove1, beyond] = [2n ** 53n + 1n, 2n ** 150n];
    const denominator = 2n ** 203n;
    assert.equal(roundedRatio(tieAbove1 * (beyond + 1n), denominator), 1 + 2 ** -52);
    assert.equal(roundedRatio(tieAbove1 * (beyond - 1n), denominator), 1);
    assert.equal(roundedRatio(tieAbove1 * beyond, denominator), 1);
    assert.equal(roundedRatio(0n, 7n), 0);
    assert.equal(roundedRatio(1n, 3n), 1 / 3);
    assert.equal(roundedRatio(1n, 2n ** 1080n), 0);
  });
  it("rounds a square root of a ratio once", () => {
    assert.equal(roundedRootRatio(0n, 9n), 0);
    assert.equal(roundedRootRatio(9n, 25n), 0.6);
    assert.equal(roundedRootRatio(2n, 1n), Math.SQRT2);
    assert.equal(roundedRootRatio(1n, 2n), Math.SQRT1_2);
    assert.equal(roundedRootRatio(2n ** 2000n, 1n), 2 ** 1000);
    assert.equal(roundedRootRatio(1n, 2n ** 2000n), 2 ** -1000);
  });
  it("rounds a square root past a tie up, whether the root or the division left the remainder", () => {
    const tieSquared = (2n ** 53n + 1n) ** 2n;
    assert.equal(roundedRootRatio(tieSquared * 2n ** 86n, 2n ** 192n), 1, "an exact tie goes to even");
    assert.equal(roundedRootRatio(tieSquared * 2n ** 86n + 1n, 2n ** 192n), 1 + 2 ** -52, "the root's remainder");
    assert.equal(roundedRootRatio(tieSquared * 2n ** 200n + 1n, 2n ** 306n), 1 + 2 ** -52, "the division's remainder");
  });
  it("is offered only for |r| above one half, where it is the sharper", () => {
    const [halfP] = valuesOf(["=CORREL.TEST({1;-1;0;0},{1;0;-1;0})"]);
    assert.equal(halfP, correlationTail(0.5, 4), "r = ½ keeps r's route");
    const pairs = { ys: [1, 2, 4, 3], xs: [2, 1, 3, 5] };
    [0, 0.5, -0.5, Number.NaN].forEach((r) => assert.equal(sharperComplement(pairs, r), undefined, String(r)));
    assert.deepEqual(sharperComplement(pairs, 0.6), correlationComplement(pairs));
    assert.equal(sharperComplement({ ys: [1, 1], xs: [1, 2] }, 0.9), undefined);
  });
});

const baseSeed = Number(process.env["CORRELATION_COMPLEMENT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const MIN_PAIRS = 3;
const PAIR_RANGE = 30;
// Where 1 − r² formed from r still holds this many of its digits, both routes must agree on p.
const WELL_RESOLVED_COMPLEMENT = 1e-4;
const AGREEMENT = 1e-8;
// At or below this |r| the exact 1 − r² is not used and p must come out as r alone gives it.
const SHARPER_ABOVE = 0.5;
// Noise from far above the spread of slope·x (r near 0) to far below it (r within rounding of ±1).
const NOISE_TOP_EXPONENT = 3;
const NOISE_EXPONENT_SPAN = 9;

/** Pairs with a correlation anywhere from −1 to 1: y = slope·x plus noise of a random size. */
function generatedPairs(random: Random): { ys: number[]; xs: number[] } {
  const n = MIN_PAIRS + Math.floor(random() * PAIR_RANGE);
  const xs = Array.from({ length: n }, () => Math.round((random() - 0.5) * 200) / 4);
  const [slope, noise] = [random() * 4 - 2, 10 ** (NOISE_TOP_EXPONENT - random() * NOISE_EXPONENT_SPAN)];
  return { ys: xs.map((value) => slope * value + noise * (random() - 0.5)), xs };
}

/** Each generated pair set with a correlation, as CORREL.TEST reads it (y first). */
const withCorrelation = (seed: number, check: (pairs: { ys: number[]; xs: number[] }, r: number) => void): void =>
  forTrials(seed, TRIALS, (random) => {
    const pairs = generatedPairs(random);
    const r = correlation(pairs);
    if (!isSpreadsheetErrorValue(r)) check(pairs, r);
  });

describe(`generated pairs (seed ${baseSeed}; rerun with CORRELATION_COMPLEMENT_SEED=${baseSeed})`, () => {
  it("leaves CORREL.TEST's p as it was for |r| up to one half", () => {
    const checked: number[] = [];
    withCorrelation(baseSeed, (pairs, r) => {
      if (Math.abs(r) > SHARPER_ABOVE) return;
      checked.push(r);
      assert.equal(correlationTest({ x: pairs.ys, y: pairs.xs }), correlationTail(r, pairs.ys.length), JSON.stringify(pairs));
    });
    assert.ok(checked.length > 0, "some generated correlations are at most one half");
  });
  it("agrees with p from r wherever r still resolves 1 − r²", () => {
    withCorrelation(baseSeed + 1, (pairs, r) => {
      if ((1 - r) * (1 + r) < WELL_RESOLVED_COMPLEMENT) return;
      const [exact, fromR] = [correlationTest({ x: pairs.ys, y: pairs.xs }), correlationTail(r, pairs.ys.length)];
      assert.ok(isCloseTo(exact, fromR, AGREEMENT), `${String(exact)} against ${fromR}`);
    });
  });
  it("is the same either way round, in [0, 1], and within rounding of 1 − r²", () => {
    withCorrelation(baseSeed + 2, (pairs, r) => {
      const [complement, swapped] = [complementValue(pairs), complementValue({ ys: pairs.xs, xs: pairs.ys })];
      assert.equal(complement, swapped);
      assert.ok(typeof complement === "number" && complement >= 0 && complement <= 1, JSON.stringify(pairs));
      assert.ok(Math.abs(complement - (1 - r) * (1 + r)) <= AGREEMENT, `${complement} against r = ${r}`);
    });
  });
});
