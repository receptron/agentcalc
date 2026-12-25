import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The binomial identity fits taken on their failures, and those kept on their successes.

const COEFFICIENT_COLUMN = 1;
const ERROR_COLUMN = 2;
const Z_COLUMN = 3;
const EDGE_SCALES = [1e-12, 1e-3, 1, 1e3, 1e12, 3, 7, -2];
// Each scaled fit is a few roundings and IRLS's settling from the unit one.
const RELATIVE_TOLERANCE = 1e-9;
const SETTLED_TOLERANCE = 1e-12;
// Three rows one success short of these trials, at a constant column: the share's 1 − μ is 1/T, about 8 ulps of 1.
const NEAR_EDGE_TRIALS = 1.1e15;
const CONSTANT_COLUMN_SCALES = [1, 3, 1e12];
// Codex's pairs of rows a few successes in 2^53 each, beside one row of all successes: their slope's z is about −4.73.
const REPLICATED_PAIRS = 512;
const REPLICATED_Z = 4.5;
// Codex's rows 1 and 2 short of 2^53 trials at a constant column of 3: (1 − k/2^53)/3, rounded exactly (Python's
// fractions), are distinct doubles.
const COPIES = 512;
const SHORT_COUNTS = [1, 2];
const ROUNDED_THIRDS = [0.3333333333333333, 0.33333333333333326];
// Codex's trials whose (T − 2)/T round, exactly, to neighbouring doubles; 2/T rounds to a midpoint for the first.
const TWO_SHORT_TRIALS = [7205759403792793, 2 ** 53];
const ROUNDED_TWO_SHORT = [0.9999999999999997, 0.9999999999999998];
// Codex's 640 rows of three and two failures, one of 2^53 − 1 trials, the rest 2^53: the exact share rounds to this.
// Codex's rows a reflected fit settles only through the saturation fallback, whose candidate predicts the failures' ¼.
const REFLECTED_TRIALS = 2 ** 52;
const REFLECTED_TINY_TRIALS = 2 ** -167;
const REFLECTED_X = 1.2 * 2 ** -110;
const REFLECTED_FALLBACK_ROWS = [
  [(7 * REFLECTED_TRIALS) / 8, REFLECTED_X, REFLECTED_TRIALS],
  [(5 * REFLECTED_TRIALS) / 8, REFLECTED_X, REFLECTED_TRIALS],
  [(3 * REFLECTED_TINY_TRIALS) / 4, 1.5, REFLECTED_TINY_TRIALS],
  [(3 * REFLECTED_TINY_TRIALS) / 4, 1.5, REFLECTED_TINY_TRIALS],
];
const MIXED_COPIES = 640;
const MIXED_ROUNDED = 0.9999999999999997;
// Codex's copies whose summed counts pass 2^53, with (T − k)/T rounded exactly (Python's fractions).
const UNEVEN_COPIES = [5, 640];
const UNEVEN_CASES = [
  { trials: 2 ** 53 - 1, short: 1, rounded: 0.9999999999999999 },
  { trials: 2 ** 53, short: 1, rounded: 0.9999999999999999 },
  { trials: 2 ** 53, short: 2, rounded: 0.9999999999999998 },
];
// A reflected fit with a slope, its constant near 1 and its other shares moderate.
const TRIALS_NEAR_EDGE = 1e15;
const SUMMARY_SUCCESSES = [TRIALS_NEAR_EDGE - 1, 3e14, 4e14];

// One failure in 1e15 trials beside two interior rows (tests/tools/generate_glm_upper_edge_reference.py).
interface UpperEdgeCase {
  successes: number[];
  trials: number;
  xs: number[];
  coefficients: number[];
  failureCoefficients: number[];
  standardErrors: number[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const isUpperEdgeCase = (value: unknown): value is UpperEdgeCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "trials") === "number" &&
  ["successes", "xs", "coefficients", "failureCoefficients", "standardErrors"].every((key) => isNumberList(Reflect.get(value, key)));

const numberAt = (table: CellValue[][], row: number, column: number): number => {
  const value = table[row]?.[column];
  assert.equal(typeof value, "number", JSON.stringify(table[0]));
  return Number(value);
};
const isNear = (value: number, reference: number, tolerance = RELATIVE_TOLERANCE): boolean => Math.abs(value - reference) <= tolerance * Math.abs(reference);

describe("GLM's binomial identity fit near all its trials, taken on its failures", () => {
  it("answers an upper-edge fit as mpmath does in any units, in either orientation", () => {
    const formula = '=GLM(A1:A3,B1:B3,"binomial","identity",,,,C1:C3)';
    referenceCases("glm-upper-edge-reference.json", isUpperEdgeCase).forEach(({ successes, trials, xs, coefficients, failureCoefficients, standardErrors }) =>
      [false, true].forEach((complement) => {
        const [constant = 0, slope = 0] = complement ? failureCoefficients : coefficients;
        EDGE_SCALES.forEach((scale) => {
          const table = spilledBeside(
            formula,
            successes.map((y, row) => [complement ? trials - y : y, (xs[row] ?? 0) * scale, trials]),
          );
          const expected = [constant, slope / scale, standardErrors[0] ?? 0, (standardErrors[1] ?? 0) / Math.abs(scale)];
          const answers = [
            numberAt(table, 1, COEFFICIENT_COLUMN),
            numberAt(table, 2, COEFFICIENT_COLUMN),
            numberAt(table, 1, ERROR_COLUMN),
            numberAt(table, 2, ERROR_COLUMN),
          ];
          answers.forEach((answer, at) =>
            assert.ok(isNear(answer, expected[at] ?? 0, SETTLED_TOLERANCE), `complement ${complement} at ${scale}: ${answer} against ${expected[at]}`),
          );
        });
      }),
    );
  });

  it("answers a constant column's share and standard error near all the trials in any units", () => {
    const formula = '=GLM(A1:A3,B1:B3,"binomial","identity",FALSE,,,C1:C3)';
    const expected = Math.sqrt((1 - 1 / NEAR_EDGE_TRIALS) / 3) / NEAR_EDGE_TRIALS;
    CONSTANT_COLUMN_SCALES.forEach((scale) => {
      const table = spilledBeside(
        formula,
        [0, 1, 2].map(() => [NEAR_EDGE_TRIALS - 1, scale, NEAR_EDGE_TRIALS]),
      );
      const [share, error] = [numberAt(table, 1, COEFFICIENT_COLUMN) * scale, numberAt(table, 1, ERROR_COLUMN) * scale];
      assert.ok(isNear(share, 1 - 1 / NEAR_EDGE_TRIALS, SETTLED_TOLERANCE), `at ${scale}: share ${share}`);
      assert.ok(isNear(error, expected, SETTLED_TOLERANCE), `at ${scale}: ${error} against ${expected}`);
    });
  });
});

describe("GLM's constant column taken on its failures, at the doubles' last digit", () => {
  it("answers each count's correctly rounded share over the entry", () => {
    const formula = `=GLM(A1:A${COPIES},B1:B${COPIES},"binomial","identity",FALSE,,,C1:C${COPIES})`;
    const answers = SHORT_COUNTS.map((short) => {
      const rows = Array.from({ length: COPIES }, () => [2 ** 53 - short, 3, 2 ** 53]);
      return numberAt(spilledBeside(formula, rows), 1, COEFFICIENT_COLUMN);
    });
    assert.deepEqual(answers, ROUNDED_THIRDS);
  });

  it("answers a constant of 1 its count totals' share, rounded once", () => {
    const formula = `=GLM(A1:A${COPIES},B1:B${COPIES},"binomial","identity",FALSE,,,C1:C${COPIES})`;
    const answers = TWO_SHORT_TRIALS.map((trials) => {
      const rows = Array.from({ length: COPIES }, () => [trials - 2, 1, trials]);
      return numberAt(spilledBeside(formula, rows), 1, COEFFICIENT_COLUMN);
    });
    assert.deepEqual(answers, ROUNDED_TWO_SHORT);
  });

  it("keeps the totals' low digits where copies are not a power of two", () => {
    const answers = UNEVEN_COPIES.flatMap((copies) =>
      UNEVEN_CASES.map(({ trials, short }) => {
        const formula = `=GLM(A1:A${copies},B1:B${copies},"binomial","identity",FALSE,,,C1:C${copies})`;
        const rows = Array.from({ length: copies }, () => [trials - short, 1, trials]);
        return numberAt(spilledBeside(formula, rows), 1, COEFFICIENT_COLUMN);
      }),
    );
    assert.deepEqual(
      answers,
      UNEVEN_COPIES.flatMap(() => UNEVEN_CASES.map(({ rounded }) => rounded)),
    );
  });

  it("rounds a quotient near a midpoint the exact way, with mixed trials and failures", () => {
    const rows = Array.from({ length: MIXED_COPIES }, (_, row) => {
      const trials = row === 0 ? 2 ** 53 - 1 : 2 ** 53;
      return [trials - (row % 2 === 0 ? 3 : 2), 1, trials];
    });
    const formula = `=GLM(A1:A${MIXED_COPIES},B1:B${MIXED_COPIES},"binomial","identity",FALSE,,,C1:C${MIXED_COPIES})`;
    assert.equal(numberAt(spilledBeside(formula, rows), 1, COEFFICIENT_COLUMN), MIXED_ROUNDED);
  });
});

describe("GLM's binomial identity fit on its failures, against the failures fitted as successes", () => {
  it("answers the same summary, the slope negated and the constant's inference recomputed", () => {
    const formula = '=GLM(A1:A3,B1:B3,"binomial","identity",,,,C1:C3)';
    const reflected = spilledBeside(
      formula,
      SUMMARY_SUCCESSES.map((count, x) => [count, x, TRIALS_NEAR_EDGE]),
    );
    const direct = spilledBeside(
      formula,
      SUMMARY_SUCCESSES.map((count, x) => [TRIALS_NEAR_EDGE - count, x, TRIALS_NEAR_EDGE]),
    );
    assert.deepEqual(reflected.slice(3), direct.slice(3));
    assert.equal(numberAt(reflected, 2, COEFFICIENT_COLUMN), -numberAt(direct, 2, COEFFICIENT_COLUMN));
    const [constant, error] = [numberAt(reflected, 1, COEFFICIENT_COLUMN), numberAt(reflected, 1, COEFFICIENT_COLUMN + 1)];
    assert.ok(isNear(constant, 1 - numberAt(direct, 1, COEFFICIENT_COLUMN)) && error === numberAt(direct, 1, COEFFICIENT_COLUMN + 1));
    assert.ok(isNear(numberAt(reflected, 1, Z_COLUMN), constant / error));
    assert.ok(numberAt(reflected, 1, Z_COLUMN + 2) < constant && constant < numberAt(reflected, 1, Z_COLUMN + 3));
  });
});

describe("GLM's binomial identity fit kept on its successes", () => {
  it("keeps the successes where the failures would round away a difference between rows", () => {
    const [trials, apart] = [2 ** 120, 2 ** -54];
    const grouped = [0.25 + apart, 0.25 - apart, 0.875, 0.875].map((share, row) => [share * trials, row < 2 ? 0 : 1, trials]);
    const pearson = spilledBeside('=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)', grouped).find((row) => row[0] === "Pearson chi2")?.[1];
    assert.equal(pearson, (2 * trials * apart ** 2) / (0.25 * 0.75));
    const contrast = [
      [0.25 - apart, -1],
      [0.25 + apart, 1],
    ].map(([share = 0, x = 0]) => [share * 2 ** 112, x, 2 ** 112]);
    const slopeZ = numberAt(spilledBeside('=GLM(A1:A3,B1:B3,"binomial","identity",,,,C1:C3)', [...contrast, [1, 0, 1]]), 2, Z_COLUMN);
    assert.ok(slopeZ > 1, `${slopeZ}`);
    const thirds = 1.5 * 2 ** 112;
    const rounded = [0.625, 0.625 - 2 ** -53].map((share, row) => [share * 2 ** 112, row === 0 ? -1 : 1, thirds]);
    const roundedZ = numberAt(spilledBeside('=GLM(A1:A3,B1:B3,"binomial","identity",,,,C1:C3)', [...rounded, [1, 0, 1]]), 2, Z_COLUMN);
    assert.ok(roundedZ < -1, `${roundedZ}`);
    const [large, smaller] = [61 * 2 ** 47, 60 * 2 ** 47];
    const nearNone = Array.from({ length: REPLICATED_PAIRS }, () => [
      [9, 0, large],
      [8, 1, smaller],
    ]).flat();
    const rows = [...nearNone, [1, 0, 1]];
    const range = `A1:A${rows.length},B1:B${rows.length},"binomial","identity",,,,C1:C${rows.length}`;
    const nearNoneZ = numberAt(spilledBeside(`=GLM(${range})`, rows), 2, Z_COLUMN);
    assert.ok(nearNoneZ < -REPLICATED_Z, `${nearNoneZ}`);
  });
});

describe("GLM's binomial identity fit kept on its successes where some row has none", () => {
  it("keeps the closed-form contrast of two groups near none beside rows of 9 in 16", () => {
    const groupTrials = [61 * 2 ** 47, 57 * 2 ** 47];
    const block = [
      [0, 0, groupTrials[0]],
      [0, 1, groupTrials[1]],
      [9, 0, 16],
      [9, 1, 16],
    ];
    const rows = Array.from({ length: REPLICATED_PAIRS }, () => block).flat();
    const range = `A1:A${rows.length},B1:B${rows.length},"binomial","identity",,,,C1:C${rows.length}`;
    const z = numberAt(spilledBeside(`=GLM(${range})`, rows), 2, Z_COLUMN);
    const [first, second] = groupTrials.map((trials = 0) => {
      const share = 9 / (trials + 16);
      return { share, variance: (share * (1 - share)) / (REPLICATED_PAIRS * (trials + 16)) };
    });
    const closedForm = ((second?.share ?? 0) - (first?.share ?? 0)) / Math.sqrt((first?.variance ?? 0) + (second?.variance ?? 0));
    assert.ok(isNear(z, closedForm), `${z} against ${closedForm}`);
  });

  it("certifies a reflected fit's saturation over its failures, not its successes", () => {
    const table = spilledBeside('=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)', REFLECTED_FALLBACK_ROWS);
    assert.deepEqual([table[1]?.[1], Math.abs(numberAt(table, 2, COEFFICIENT_COLUMN))], [0.75, 0], JSON.stringify(table[0]));
  });
});
