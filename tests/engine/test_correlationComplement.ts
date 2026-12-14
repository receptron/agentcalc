// 1 − r² from the residual of one side on the other, for correlations within rounding of ±1, where 1 − r²
// formed from r is 0 and CORREL.TEST's p and CORREL.CI's bound with it. Checked against exact arithmetic on
// the doubles read (tests/tools/generate_correlation_complement_reference.py, mpmath's betainc and atanh), the
// issue's examples, and generated data. Generated cases print their seed; rerun one with
// CORRELATION_COMPLEMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { correlationComplement, sharperComplement } from "../../src/engine/functions/correlation-complement-math.ts";
import { correlation } from "../../src/engine/functions/analysis-math.ts";
import { correlationTail } from "../../src/engine/functions/correlation-tests-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The residual's entries are each off by a few ε of the spread, so √(1 − r²) is good to this many ε·√n.
const ROOT_ERROR_IN_EPSILONS = 4;
// Past this predicted relative error in p, only its sign is checked: p moves as (1 − r²)^((n − 2)/2).
const RESOLVED_P_ERROR = 1e-3;
const P_TOLERANCE_FLOOR = 1e-12;
const ABSOLUTE_FLOOR = 1e-300;
const BOUND_TOLERANCE = 1e-12;
const PAIRS_WITHOUT_FREEDOM = 2;
const PARTIAL_PAIRS_WITHOUT_FREEDOM = 3;

interface TestCase {
  x: number[];
  y: number[];
  complement: number;
  p: number;
}
interface PartialCase extends TestCase {
  covariate: number[];
  r: number;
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
const isTestCase = (value: unknown): value is TestCase => isKind(value, "test") && hasColumns(value, ["x", "y"]) && hasNumbers(value, ["complement", "p"]);
const isPartialCase = (value: unknown): value is PartialCase =>
  isKind(value, "partial") && hasColumns(value, ["x", "y", "covariate"]) && hasNumbers(value, ["r", "complement", "p"]);
const isIntervalCase = (value: unknown): value is IntervalCase =>
  isKind(value, "interval") &&
  hasColumns(value, ["x", "y", "bounds"]) &&
  hasNumbers(value, ["confidence"]) &&
  typeof Reflect.get(value, "alternative") === "string";

const isReferenceCase = (value: unknown): value is TestCase | PartialCase | IntervalCase => isTestCase(value) || isPartialCase(value) || isIntervalCase(value);
const referenceCaseList = referenceCases("correlation-complement-reference.json", isReferenceCase);
const testCases = referenceCaseList.filter(isTestCase);
const partialCases = referenceCaseList.filter(isPartialCase);
const intervalCases = referenceCaseList.filter(isIntervalCase);

const rowsOf = (columns: readonly (readonly number[])[]): number[][] => (columns[0] ?? []).map((_, row) => columns.map((column) => column[row] ?? 0));
const correlationTest = ({ x, y }: { x: number[]; y: number[] }): CellValue => valuesOf([`=CORREL.TEST(A1:A${x.length},B1:B${x.length})`], [x, y])[0] ?? null;
const partialRow = ({ x, y, covariate }: PartialCase): CellValue[] =>
  spilledBeside(`=PARTIAL.CORREL(A1:A${x.length},B1:B${x.length},C1:C${x.length})`, rowsOf([x, y, covariate]))[1] ?? [];
const intervalRow = ({ x, y, confidence, alternative }: IntervalCase): CellValue[] =>
  spilledBeside(`=CORREL.CI(A1:A${x.length},B1:B${x.length},${confidence},"${alternative}")`, rowsOf([x, y]))[0] ?? [];

/** p's relative error predicted from √(1 − r²)'s: twice it in 1 − r², raised to (n − k)/2. */
const predictedPError = (complement: number, n: number, withoutFreedom: number): number =>
  (n - withoutFreedom) * ((ROOT_ERROR_IN_EPSILONS * Number.EPSILON * Math.sqrt(n)) / Math.sqrt(complement));

/** Whether the exact √(1 − r²) stands above the residual's rounding, where the engine takes it from the residual. */
const isResolved = (complement: number, n: number): boolean => complement === 0 || Math.sqrt(complement) > Number.EPSILON * Math.sqrt(n);

/** p within its predicted error where that resolves it; else, where the residual is used, positive exactly where the
 *  reference is; below the residual's rounding, only a probability. */
function assertP(actual: CellValue | undefined, expected: number, predicted: number, resolved: boolean, label: string): void {
  assert.ok(typeof actual === "number" && actual >= 0 && actual <= 1, `${label}: ${String(actual)}`);
  if (predicted <= RESOLVED_P_ERROR) {
    const tolerance = Math.max(predicted, P_TOLERANCE_FLOOR) * expected + ABSOLUTE_FLOOR;
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} against ${expected}`);
  } else if (resolved) assert.equal(actual > 0, expected > 0, `${label}: ${actual} against ${expected}`);
}

describe("correlations within rounding of ±1, against exact arithmetic", () => {
  it("1 − r² from the residual is within a few ε·√n of the exact one in its root", () => {
    testCases.forEach(({ x, y, complement }, index) => {
      const actual = correlationComplement({ ys: x, xs: y });
      assert.ok(typeof actual === "number", `case ${index}`);
      const error = Math.abs(Math.sqrt(actual) - Math.sqrt(complement));
      assert.ok(error <= ROOT_ERROR_IN_EPSILONS * Number.EPSILON * Math.sqrt(x.length), `case ${index}: ${actual} against ${complement}`);
    });
  });
  it("answers CORREL.TEST's p", () => {
    testCases.forEach((testCase, index) => {
      const predicted = predictedPError(testCase.complement, testCase.x.length, PAIRS_WITHOUT_FREEDOM);
      assertP(correlationTest(testCase), testCase.p, predicted, isResolved(testCase.complement, testCase.x.length), `case ${index}`);
    });
  });
  it("answers PARTIAL.CORREL's r and p", () => {
    partialCases.forEach((partialCase, index) => {
      const row = partialRow(partialCase);
      assert.ok(typeof row[1] === "number" && Math.abs(row[1] - partialCase.r) <= Number.EPSILON, `case ${index}: r ${String(row[1])}`);
      const predicted = predictedPError(partialCase.complement, partialCase.x.length, PARTIAL_PAIRS_WITHOUT_FREEDOM);
      assertP(row[4], partialCase.p, predicted, isResolved(partialCase.complement, partialCase.x.length), `case ${index}`);
    });
  });
  it("answers CORREL.CI's bounds", () => {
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

describe("1 − r² from the residual, directly", () => {
  it("is #DIV/0! for fewer than two pairs or a side that never varies", () => {
    [
      { ys: [], xs: [] },
      { ys: [1], xs: [2] },
      { ys: [3, 3, 3], xs: [1, 2, 3] },
      { ys: [1, 2, 3], xs: [5, 5, 5] },
    ].forEach((pairs) => assert.equal(correlationComplement(pairs), DIV_ZERO_ERROR, JSON.stringify(pairs)));
  });
  it("is 0 for data in an exact ratio, 1 for uncorrelated data, and the same either way round", () => {
    assert.equal(correlationComplement({ ys: [1, 2, 3, 4], xs: [3, 6, 9, 12] }), 0);
    assert.equal(correlationComplement({ ys: [1, -1, 1, -1], xs: [1, 1, -1, -1] }), 1);
    assert.equal(correlationComplement({ ys: [1, 2, 4, 3], xs: [2, 1, 3, 5] }), correlationComplement({ ys: [2, 1, 3, 5], xs: [1, 2, 4, 3] }));
  });
  it("keeps data near the ends of the number range in range", () => {
    const xs = [1, 2, 3, 4.5];
    [1e300, 1e-300].forEach((scale) => {
      const scaled = correlationComplement({ ys: xs.map((value) => value * scale), xs });
      const plain = correlationComplement({ ys: xs.map((value) => value * 3), xs });
      assert.ok(typeof scaled === "number" && typeof plain === "number" && Math.abs(scaled - plain) <= Number.EPSILON, `${scale}: ${String(scaled)}`);
    });
  });
  it("is offered only for |r| above one half, where it is the sharper", () => {
    const pairs = { ys: [1, 2, 4, 3], xs: [2, 1, 3, 5] };
    [0, 0.5, -0.5, Number.NaN].forEach((r) => assert.equal(sharperComplement(pairs, r), undefined, String(r)));
    assert.equal(sharperComplement(pairs, 0.6), correlationComplement(pairs));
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
// At or below this |r| the residual is not used and p must come out as r alone gives it.
const SHARPER_ABOVE = 0.5;

/** Pairs with a correlation anywhere from −1 to 1: y = slope·x plus noise of a random size. */
function generatedPairs(random: Random): { ys: number[]; xs: number[] } {
  const n = MIN_PAIRS + Math.floor(random() * PAIR_RANGE);
  const xs = Array.from({ length: n }, () => Math.round((random() - 0.5) * 200) / 4);
  const [slope, noise] = [random() * 4 - 2, 10 ** (-random() * 6)];
  return { ys: xs.map((value) => slope * value + noise * (random() - 0.5)), xs };
}

describe(`generated pairs (seed ${baseSeed}; rerun with CORRELATION_COMPLEMENT_SEED=${baseSeed})`, () => {
  it("leaves CORREL.TEST's p as it was for |r| up to one half", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const pairs = generatedPairs(random);
      const r = correlation(pairs);
      if (isSpreadsheetErrorValue(r) || Math.abs(r) > SHARPER_ABOVE) return;
      assert.equal(correlationTest({ x: pairs.ys, y: pairs.xs }), correlationTail(r, pairs.ys.length), JSON.stringify(pairs));
    });
  });
  it("agrees with p from r wherever r still resolves 1 − r²", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const pairs = generatedPairs(random);
      const r = correlation(pairs);
      if (isSpreadsheetErrorValue(r) || (1 - r) * (1 + r) < WELL_RESOLVED_COMPLEMENT) return;
      const [fromResidual, fromR] = [correlationTest({ x: pairs.ys, y: pairs.xs }), correlationTail(r, pairs.ys.length)];
      assert.ok(
        typeof fromResidual === "number" && Math.abs(fromResidual - fromR) <= AGREEMENT * fromR + ABSOLUTE_FLOOR,
        `${String(fromResidual)} against ${fromR}`,
      );
    });
  });
  it("is the same either way round, and in [0, 1]", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const pairs = generatedPairs(random);
      const [complement, swapped] = [correlationComplement(pairs), correlationComplement({ ys: pairs.xs, xs: pairs.ys })];
      assert.equal(complement, swapped);
      assert.ok(typeof complement === "number" && complement >= 0 && complement <= 1, JSON.stringify(pairs));
    });
  });
});
