import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import {
  CORRECTION_SHARE,
  correctionAccepted,
  correctionRounding,
  moveRises,
  observedFor,
  positiveDefinite,
  predictorRounding,
} from "../../src/engine/functions/glm-observed-math.ts";
import { DEFAULT_ALPHA } from "../../src/engine/functions/glm-families.ts";
import type { CellValue } from "../../src/engine/types.ts";

// x's units, from small to large; each fit should only rescale its slope and standard error by 1/s.
const SCALES = [1e-12, 1e-3, 1, 1e3, 1e12];
const UNIT_SCALE = 1;
// Each scaled fit is a few roundings and IRLS's settling from the unit one.
const RELATIVE_TOLERANCE = 1e-9;
const STRATA_OUTCOMES = [0, 0, 1, 1, 1, 0];
const COUNTS = [1, 2, 1, 3, 4, 5];
const COEFFICIENT_COLUMN = 1;
const ERROR_COLUMN = 2;
const Z_COLUMN = 3;
// Codex's pairs of rows a few successes in 2^53 each, beside one row of all successes: their slope's z is about −4.73.
const REPLICATED_PAIRS = 512;
const REPLICATED_Z = 4.5;
const SLOPE_ROW_WITH_CONSTANT = 2;
const SLOPE_ROW_ALONE = 1;
const BINOMIAL_TRIALS = [4, 16];
// The edge cases' units also include scales between the powers of ten, and a negative one.
const EDGE_SCALES = [...SCALES, 3, 7, -2];
// Codex's unequal trials: one row of a single trial beside rows of LARGE_TRIALS, and the same rows times TRIALS_FACTOR.
const LARGE_TRIALS = 1e8;
const TRIALS_FACTOR = 1000;
// Successes a few ulps short of all the trials, a perfect fit at a mean just under 1.
const NEAR_ALL_TRIALS = 1e12;
const TINY_OUTCOME = 1e-8;
// How far the zero-multiplier case is moved off its boundary maximum, inward and outward.
const PERTURBATIONS = [1e-4, 1e-6];
const NONDEFAULT_ALPHA = 0.3;
// Codex's boundary rows, each repeated so a plain score sum's rounding would cross the edge.
const REPEATS = 50;
// Outcomes and counts at the far ends of the doubles, where a squared mean overflows or underflows.
const HUGE_COUNT = 1e155;
const TINY_COUNT = 1e-160;
const LARGE_COUNT = 1e16;
// Codex's Gamma outcomes, tiny against IRLS's absolute step floor, and a negative binomial alpha near the Poisson.
const GAMMA_UNIT = 1e-11;
const NEAR_POISSON_ALPHA = 1e-6;
// The slowly converging negative binomial settles to within a few roundings of one answer in every unit.
const SETTLED_TOLERANCE = 1e-12;
// A small move's gain holds its second-order term to a few digits, where a log ratio loses it entirely.
const SMALL_MOVE_TOLERANCE = 1e-3;
// Gamma's identity fit is equivariant in y: outcomes times this give coefficients times it.
const OUTCOME_FACTORS = [1e-11, 1e11];
const MANY_TRIALS = 1e9;
// A log-link predictor so far below 0 that 1 − e^η rounds to 1.
const FAR_PREDICTOR = -200;
// A score or curvature near the edge holds its limit to the rounding of 1 − EDGE_MEAN.
const LIMIT_TOLERANCE = 1e-11;
// Unit score sums carry only a few ulps of rounding.
const UNIT_SUM_ROUNDING = 1e-14;
// The second group's mean, (3e15 + 5e15) / 2, fitted by its own column.
const GROUP_MEAN = 4e15;
// A mean IRLS leaves just off the edge it is drawn to.
const EDGE_MEAN = 1e-12;
// Codex's second group, fitted by its own column: small, then far larger than the first group's outcomes.
const OTHER_GROUP_OUTCOMES = [10, 1e12];
const BLOCK_SLOPE_ROW = 2;
// Codex's Gaussian outcomes, whose IRLS weights (μ⁴ under the inverse link, μ² under the log) span many powers of ten.
const GAUSSIAN_INVERSE_OUTCOMES = [2, 100, 5, 1];
const GAUSSIAN_LOG_OUTCOMES = [1, 5, 1, 1000];
// Weights spanning 1e8 carry the information matrix's inversion rounding, about 1e8·eps, into the standard errors.
const WIDE_WEIGHT_ERROR_TOLERANCE = 1e-7;
// A fit settled to rounding leaves the Gaussian inverse score a few hundred ulps of its terms; one stopped while
// Fisher scoring still closes in, as an allowance carrying the weights' spread would stop it, leaves far more.
const STATIONARY_SHARE = 1e-10;
// Codex's successes out of MANY_TRIALS: every row has both outcomes, the last one success short of all.
const BOTH_OUTCOME_SUCCESSES = [1e8, 9e8, 999999999];
// Its last mean is 1e-9 below 1, so 1 − μ, and the standard errors through it, carry rounding of eps / 1e-9.
const NEAR_EDGE_ERROR_TOLERANCE = 1e-7;
// Three rows one success short of these trials, at a constant column: the share's 1 − μ is 1/T, about 8 ulps of 1.
const NEAR_EDGE_TRIALS = 1.1e15;
const CONSTANT_COLUMN_SCALES = [1, 3, 1e12];
// Codex's outcomes over x = 0…4: the residual [1, −2, 1, 0, 0] is orthogonal to both columns, so least squares fits
// an intercept of exactly 0, a slope of 2, and a scale of 6 / 3.
const ZERO_INTERCEPT_OUTCOMES = [1, 0, 5, 6, 8];
const OLS_SLOPE = 2;
const OLS_SCALE = 2;
const INTERCEPT_ROW = 1;
// Codex's counts near the smallest doubles at an x near 1e60: unscaled, the covariance (about 6.7e−321) is subnormal
// and loses its digits.
const FAR_SMALL_COUNTS = [1e-200, 2e-200, 3e-200];
const FAR_LARGE_X = 1e60;
// The reciprocal extreme: counts near 1e200 at an x near 1e−60, which the default design leaves #NUM!.
const FAR_LARGE_COUNTS = [1e200, 2e200, 3e200];
const FAR_SMALL_X = 1e-60;
// Codex's rows where lowering the slope always raises the likelihood: the x = 1 group has outcomes only of 0.
const DIVERGING_ROWS = [
  [1, 0],
  [3, 0],
  [0, 1],
  [0, 1],
];
const DIVERGING_BINOMIAL_ROWS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [0, 1],
];
// Codex's two groups, each fitted by its own column: the first answers ln 2 whatever the second's outcomes.
const SECOND_GROUP_OUTCOMES = [10, 1e15];
// Codex's Gaussian inverse outcomes u·(1, 2, 3) at a constant x: the fit is 1/(2u), its error 1/(4√3·u).
const FAR_OUTCOME_UNITS = [1e65, 1e-65];
const INVERSE_MEAN_FACTOR = 2;
const INVERSE_ERROR_FACTOR = 4 * Math.sqrt(3);

/** The #511 strata: x = −s in the first three rows, +s in the last three. */
const strata = (scale: number): number[][] => STRATA_OUTCOMES.map((y, row) => [y, row < STRATA_OUTCOMES.length / 2 ? -scale : scale]);
const countLine = (scale: number): number[][] => COUNTS.map((y, row) => [y, (row + 1) * scale]);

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

/** The slope and its standard error, each times the scale. */
function scaledSlope(formula: string, rowsAt: (scale: number) => number[][], slopeRow: number, scale: number): [number, number] {
  const table = spilledBeside(formula, rowsAt(scale));
  return [numberAt(table, slopeRow, COEFFICIENT_COLUMN) * scale, numberAt(table, slopeRow, ERROR_COLUMN) * Math.abs(scale)];
}

function expectUnitFree(
  formula: string,
  rowsAt: (scale: number) => number[][],
  slopeRow: number,
  tolerance = RELATIVE_TOLERANCE,
  errorTolerance = tolerance,
): void {
  const [unitSlope, unitError] = scaledSlope(formula, rowsAt, slopeRow, UNIT_SCALE);
  EDGE_SCALES.forEach((scale) => {
    const [slope, error] = scaledSlope(formula, rowsAt, slopeRow, scale);
    assert.ok(
      isNear(slope, unitSlope, tolerance) && isNear(error, unitError, errorTolerance),
      `${formula} at ${scale}: ${slope}, ${error} against ${unitSlope}, ${unitError}`,
    );
  });
}

describe("GLM's fit in any units of x", () => {
  it("answers the binomial strata's slope ln 2 / s at every scale", () => {
    SCALES.forEach((scale) => {
      const [slope] = scaledSlope('=GLM(A1:A6,B1:B6,"binomial")', strata, SLOPE_ROW_WITH_CONSTANT, scale);
      assert.ok(isNear(slope, Math.LN2), `at ${scale}: ${slope}`);
    });
    expectUnitFree('=GLM(A1:A6,B1:B6,"binomial")', strata, SLOPE_ROW_WITH_CONSTANT);
  });

  it("rescales every other family's slope and standard error only by the units", () => {
    expectUnitFree('=GLM(A1:A6,B1:B6,"poisson")', strata, SLOPE_ROW_WITH_CONSTANT);
    ["gaussian", "gamma", "negativebinomial"].forEach((family) => expectUnitFree(`=GLM(A1:A6,B1:B6,"${family}","log",FALSE)`, countLine, SLOPE_ROW_ALONE));
  });

  it("is #NUM! for a maximum with a mean on the family's edge, whatever the units", () => {
    const line = (scale: number): number[][] => [0, 1, 2, 3, 4, 5].map((y) => [y, y * scale]);
    SCALES.forEach((scale) =>
      ["poisson", "negativebinomial"].forEach((family) =>
        assert.equal(spilledBeside(`=GLM(A1:A6,B1:B6,"${family}","identity")`, line(scale))[0]?.[0], "#NUM!", `${family} at ${scale}`),
      ),
    );
  });
});

/** The rows y, x·s (and the binomial's trials beside its raw successes), as one table. */
const scaledRows = (ys: readonly number[], scale: number, trials?: number): number[][] =>
  ys.map((y, row) => (trials === undefined ? [y, row * scale] : [y, row * scale, trials]));
const BINOMIAL_IDENTITY = '=GLM(A1:A6,B1:B6,"binomial","identity",,,,C1:C6)';
const POISSON_IDENTITY_4 = '=GLM(A1:A4,B1:B4,"poisson","identity")';

function expectAtEveryScale(verdict: "#NUM!" | "fit", formula: string, rowsAt: (scale: number) => number[][]): void {
  EDGE_SCALES.forEach((scale) => {
    const table = spilledBeside(formula, rowsAt(scale));
    const answered = verdict === "#NUM!" ? table[0]?.[0] : Number.isFinite(table[1]?.[COEFFICIENT_COLUMN]) && verdict;
    assert.equal(answered, verdict, `${formula} at ${scale}: ${JSON.stringify(table[0])} ${JSON.stringify(table[1])}`);
  });
}

/** Codex's rows: a single-trial row at the lower edge beside two large ones, each count times `factor`. */
const unequalTrials = (scale: number, factor: number, complement: boolean): number[][] =>
  [
    [0, 0, 1],
    [LARGE_TRIALS / 4, scale, LARGE_TRIALS],
    [LARGE_TRIALS / 2, 2 * scale, LARGE_TRIALS],
  ].map(([successes = 0, x = 0, trials = 1]) => [(complement ? trials - successes : successes) * factor, x, trials * factor]);

describe("GLM's maximum on the edge of the family's range", () => {
  it("is #NUM! at every scale where the maximum leaves a mean on the edge", () => {
    expectAtEveryScale("#NUM!", '=GLM(A1:A6,B1:B6,"poisson","identity")', (scale) => scaledRows([2, 5, 0, 4, 1, 0], scale));
    expectAtEveryScale("#NUM!", POISSON_IDENTITY_4, (scale) => scaledRows([0, 2, 1, 3], scale));
  });

  it("is #NUM! for the binomial's maximum on either edge, its complement on the other, at every scale", () => {
    BINOMIAL_TRIALS.forEach((trials) => {
      expectAtEveryScale("#NUM!", BINOMIAL_IDENTITY, (scale) => scaledRows([0, 1, 4, 1, 3, 4], scale, trials));
      expectAtEveryScale("#NUM!", BINOMIAL_IDENTITY, (scale) =>
        scaledRows(
          [4, 3, 0, 3, 1, 0].map((y) => y + trials - BINOMIAL_TRIALS[0]),
          scale,
          trials,
        ),
      );
    });
  });

  it("is #NUM! for an edge row of one trial among rows of many, whatever the counts' common factor", () => {
    [1, TRIALS_FACTOR].forEach((factor) =>
      [false, true].forEach((complement) =>
        expectAtEveryScale("#NUM!", '=GLM(A1:A3,B1:B3,"binomial","identity",,,,C1:C3)', (scale) => unequalTrials(scale, factor, complement)),
      ),
    );
  });

  it("is #NUM! for a boundary maximum whose score vanishes, and for the side of it that leaves the range", () => {
    expectAtEveryScale("#NUM!", POISSON_IDENTITY_4, (scale) => scaledRows([0, 5, 4, 3], scale));
    PERTURBATIONS.forEach((shift) => {
      expectAtEveryScale("#NUM!", POISSON_IDENTITY_4, (scale) => scaledRows([0, 5 - shift, 4, 3], scale));
      expectAtEveryScale("fit", POISSON_IDENTITY_4, (scale) => scaledRows([0, 5 + shift, 4, 3], scale));
    });
  });
});

describe("GLM's maximum on the edge, or just inside it", () => {
  it("is #NUM! for the binomial's log link where the maximum puts a mean on 1", () => {
    expectAtEveryScale("#NUM!", '=GLM(A1:A6,B1:B6,"binomial","log",,,,C1:C6)', (scale) => scaledRows([0, 1, 1, 2, 4, 4], scale, BINOMIAL_TRIALS[0]));
    expectAtEveryScale("fit", '=GLM(A1:A6,B1:B6,"binomial","log",,,,C1:C6)', (scale) => scaledRows([1, 1, 2, 2, 3, 3], scale, BINOMIAL_TRIALS[0]));
  });

  it("still fits a nearby maximum inside the range, at every scale", () => {
    expectUnitFree('=GLM(A1:A6,B1:B6,"poisson","identity")', (scale) => scaledRows([2, 5, 1, 4, 1, 1], scale), SLOPE_ROW_WITH_CONSTANT);
    expectUnitFree(
      `=GLM(A1:A6,B1:B6,"negativebinomial","identity",,,,${NONDEFAULT_ALPHA})`,
      (scale) => scaledRows([2, 5, 1, 4, 1, 1], scale),
      SLOPE_ROW_WITH_CONSTANT,
    );
  });

  it("fits a perfect binomial fit a few ulps under 1, and a Gamma fit of tiny outcomes, at every scale", () => {
    const nearAll = (scale: number): number[][] => [0, 1, 2].map(() => [NEAR_ALL_TRIALS - 1, scale, NEAR_ALL_TRIALS]);
    expectAtEveryScale("fit", '=GLM(A1:A3,B1:B3,"binomial","identity",FALSE,,,C1:C3)', nearAll);
    expectUnitFree('=GLM(A1:A6,B1:B6,"gamma","identity")', (scale) => COUNTS.map((y, row) => [TINY_OUTCOME * y, (row + 1) * scale]), SLOPE_ROW_WITH_CONSTANT);
  });
});

describe("GLM's fits that rounding could carry across the edge", () => {
  it("is #NUM! for repeated boundary rows in either order, the score sums taken without their rounding", () => {
    const blocks = [0, 5, 4, 3].map((y, x) => Array.from({ length: REPEATS }, () => [y, x]));
    const formula = `=GLM(A1:A${4 * REPEATS},B1:B${4 * REPEATS},"poisson","identity")`;
    expectAtEveryScale("#NUM!", formula, (scale) => blocks.flat().map(([y = 0, x = 0]) => [y, x * scale]));
    expectAtEveryScale(
      "#NUM!",
      formula,
      (scale) => blocks[0]?.flatMap((_, k) => blocks.map((block) => [block[k]?.[0] ?? 0, (block[k]?.[1] ?? 0) * scale])) ?? [],
    );
  });

  it("starts inside the range where IRLS's first step puts a mean exactly on the edge", () => {
    const outcomes = [0, 0, 1, 0, 0, 0, 0, 0, 1, 1];
    const formula = '=GLM(A1:A10,B1:B10,"binomial","identity")';
    expectAtEveryScale("fit", formula, (scale) => scaledRows(outcomes, scale));
    expectAtEveryScale("fit", formula, (scale) =>
      scaledRows(
        outcomes.map((y) => 1 - y),
        scale,
      ),
    );
  });

  it("is #NUM! for the binomial's log link where every outcome is a failure", () => {
    expectAtEveryScale("#NUM!", '=GLM(A1:A6,B1:B6,"binomial","log")', (scale) => scaledRows([0, 0, 0, 0, 0, 0], scale));
  });

  it("fits the binomial's log link near 1 where every row holds both outcomes", () => {
    const rows = (scale: number): number[][] => [MANY_TRIALS - 1, 3e8, 4e8].map((successes, x) => [successes, x * scale, MANY_TRIALS]);
    expectAtEveryScale("fit", '=GLM(A1:A3,B1:B3,"binomial","log",,,,C1:C3)', rows);
  });

  it("fits counts whose squared mean leaves the doubles, and large negative binomial counts", () => {
    [HUGE_COUNT, TINY_COUNT].forEach((count) =>
      expectAtEveryScale("fit", '=GLM(A1:A3,B1:B3,"poisson","identity",FALSE)', (scale) => [0, 1, 2].map(() => [count, scale])),
    );
    expectAtEveryScale("fit", '=GLM(A1:A3,B1:B3,"negativebinomial","identity",FALSE)', (scale) => [0, 1, 2].map(() => [LARGE_COUNT, scale]));
  });
});

describe("GLM's convergence and start in any units", () => {
  it("settles tiny Gamma outcomes and a slowly converging negative binomial the same in any units", () => {
    expectUnitFree('=GLM(A1:A4,B1:B4,"gamma","identity")', (scale) => [1, 1, 1, 31].map((y, x) => [GAMMA_UNIT * y, x * scale]), SLOPE_ROW_WITH_CONSTANT);
    const counts = [0, 50632, 40000, 28200];
    expectUnitFree(
      `=GLM(A1:A4,B1:B4,"negativebinomial","identity",,,,${NEAR_POISSON_ALPHA})`,
      (scale) => scaledRows(counts, scale),
      SLOPE_ROW_WITH_CONSTANT,
      SETTLED_TOLERANCE,
    );
  });

  it("settles Gamma's identity fit to the same coefficients in y's units, however small or large", () => {
    const rows = (factor: number): number[][] => COUNTS.map((y, row) => [factor * y, row + 1]);
    const [unitSlope] = scaledSlope('=GLM(A1:A6,B1:B6,"gamma","identity")', () => rows(1), SLOPE_ROW_WITH_CONSTANT, 1);
    OUTCOME_FACTORS.forEach((factor) => {
      const [slope] = scaledSlope('=GLM(A1:A6,B1:B6,"gamma","identity")', () => rows(factor), SLOPE_ROW_WITH_CONSTANT, 1);
      assert.ok(isNear(slope / factor, unitSlope, SETTLED_TOLERANCE), `y times ${factor}: ${slope / factor} against ${unitSlope}`);
    });
  });

  it("starts from a constant column given in any units", () => {
    const outcomes = [0, 0, 1, 0, 0, 0, 0, 0, 1, 1];
    const formula = '=GLM(A1:A10,B1:C10,"binomial","identity",FALSE)';
    const [unitConstant] = scaledSlope(formula, (scale) => outcomes.map((y, x) => [y, scale, x]), SLOPE_ROW_ALONE, 1);
    EDGE_SCALES.forEach((scale) => {
      const [constant] = scaledSlope(formula, (unit) => outcomes.map((y, x) => [y, unit, x]), SLOPE_ROW_ALONE, scale);
      assert.ok(isNear(constant, unitConstant), `at ${scale}: ${constant} against ${unitConstant}`);
    });
  });

  it("fits groups a row's absent coefficient does not reach, whatever the other column's units", () => {
    [1, 2].forEach((scale) => {
      const rows = [
        [1, 1, 0],
        [1, 1, 0],
        [3e15, 0, scale],
        [5e15, 0, scale],
      ];
      const table = spilledBeside('=GLM(A1:A4,B1:C4,"poisson","identity",FALSE)', rows);
      assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, COEFFICIENT_COLUMN), 1), `at ${scale}: ${JSON.stringify(table[1])}`);
      assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE + 1, COEFFICIENT_COLUMN) * scale, GROUP_MEAN), `at ${scale}: ${JSON.stringify(table[2])}`);
    });
  });
});

describe("GLM's slow or edge-side fits in any units", () => {
  it("settles each group against its own predictors, however large another group's", () => {
    const formula = '=GLM(A1:A6,B1:D6,"gamma","identity",FALSE)';
    const rows = (other: number): number[][] => [1, 2, 1, 4, other, other].map((y, row) => (row < 4 ? [y, 1, row, 0] : [y, 0, 0, 1]));
    const [small, large] = OTHER_GROUP_OUTCOMES.map((other) => scaledSlope(formula, () => rows(other), BLOCK_SLOPE_ROW, UNIT_SCALE)[0]);
    assert.ok(isNear(large ?? Number.NaN, small ?? Number.NaN, SETTLED_TOLERANCE), `${large} against ${small}`);
  });

  it("settles Gaussian inverse and log fits with widely spread weights the same in any units", () => {
    const fits: [string, number[]][] = [
      ["inverse", GAUSSIAN_INVERSE_OUTCOMES],
      ["log", GAUSSIAN_LOG_OUTCOMES],
    ];
    fits.forEach(([link, ys]) =>
      expectUnitFree(
        `=GLM(A1:A4,B1:B4,"gaussian","${link}")`,
        (scale) => scaledRows(ys, scale),
        SLOPE_ROW_WITH_CONSTANT,
        SETTLED_TOLERANCE,
        WIDE_WEIGHT_ERROR_TOLERANCE,
      ),
    );
  });

  it("polishes a binomial fit whose damping runs out beside the upper edge, in any units", () => {
    const formula = '=GLM(A1:A3,B1:B3,"binomial","identity",,,,C1:C3)';
    const rowsAt = (scale: number): number[][] => scaledRows(BOTH_OUTCOME_SUCCESSES, scale, MANY_TRIALS);
    const [unitSlope, unitError] = scaledSlope(formula, rowsAt, SLOPE_ROW_WITH_CONSTANT, UNIT_SCALE);
    EDGE_SCALES.forEach((scale) => {
      const [slope, error] = scaledSlope(formula, rowsAt, SLOPE_ROW_WITH_CONSTANT, scale);
      assert.ok(isNear(slope, unitSlope) && isNear(error, unitError, NEAR_EDGE_ERROR_TOLERANCE), `at ${scale}: ${slope}, ${error}`);
    });
  });
});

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

describe("GLM's fits through 0 and far from 1", () => {
  it("fits a Gaussian intercept of exactly 0 as least squares does, in any units", () => {
    const formula = "=GLM(A1:A5,B1:B5)";
    EDGE_SCALES.forEach((scale) => {
      const table = spilledBeside(formula, scaledRows(ZERO_INTERCEPT_OUTCOMES, scale));
      const scaleRow = table.find((row) => row[0] === "Scale") ?? [];
      assert.ok(Math.abs(numberAt(table, INTERCEPT_ROW, COEFFICIENT_COLUMN)) <= SETTLED_TOLERANCE, `at ${scale}: ${JSON.stringify(table[1])}`);
      assert.ok(
        isNear(numberAt(table, SLOPE_ROW_WITH_CONSTANT, COEFFICIENT_COLUMN) * scale, OLS_SLOPE, SETTLED_TOLERANCE),
        `at ${scale}: ${JSON.stringify(table[2])}`,
      );
      assert.ok(isNear(Number(scaleRow[1]), OLS_SCALE, SETTLED_TOLERANCE), `at ${scale}: ${JSON.stringify(scaleRow)}`);
    });
  });

  it("works each column near 1, so counts near the smallest doubles at an x near 1e60 still fit", () => {
    const table = spilledBeside(
      '=GLM(A1:A3,B1:B3,"poisson","identity",FALSE)',
      FAR_SMALL_COUNTS.map((y) => [y, FAR_LARGE_X]),
    );
    const mean = FAR_SMALL_COUNTS.reduce((total, y) => total + y, 0) / FAR_SMALL_COUNTS.length;
    assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, COEFFICIENT_COLUMN), mean / FAR_LARGE_X), JSON.stringify(table[1]));
    const error = Math.sqrt(mean / FAR_SMALL_COUNTS.length) / FAR_LARGE_X;
    assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, ERROR_COLUMN), error), JSON.stringify(table[1]));
  });

  it("works each column near 1, so counts near 1e200 at an x near 1e−60 still fit", () => {
    const table = spilledBeside(
      '=GLM(A1:A3,B1:B3,"poisson","identity",FALSE)',
      FAR_LARGE_COUNTS.map((y) => [y, FAR_SMALL_X]),
    );
    const mean = FAR_LARGE_COUNTS.reduce((total, y) => total + y, 0) / FAR_LARGE_COUNTS.length;
    assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, COEFFICIENT_COLUMN), mean / FAR_SMALL_X), JSON.stringify(table[1]));
    const error = Math.sqrt(mean / FAR_LARGE_COUNTS.length) / FAR_SMALL_X;
    assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, ERROR_COLUMN), error), JSON.stringify(table[1]));
  });
});

describe("GLM's divergent and separate fits", () => {
  it("is #NUM! where lowering a slope always raises the likelihood, under every family and link it reaches", () => {
    ["poisson", "negativebinomial", "gaussian"].forEach((family) => {
      const answer = spilledBeside(`=GLM(A1:A4,B1:B4,"${family}","log")`, DIVERGING_ROWS)[0]?.[0];
      assert.equal(answer, "#NUM!", `${family}`);
    });
    ["logit", "probit", "cloglog"].forEach((link) => {
      const answer = spilledBeside(`=GLM(A1:A4,B1:B4,"binomial","${link}")`, DIVERGING_BINOMIAL_ROWS)[0]?.[0];
      assert.equal(answer, "#NUM!", link);
    });
  });

  it("settles one group to its own maximum however far the other group's outcomes lie", () => {
    const rows = (other: number): number[][] => [
      [1, 1, 0],
      [3, 1, 0],
      [other, 0, 1],
      [other, 0, 1],
    ];
    SECOND_GROUP_OUTCOMES.forEach((other) => {
      const table = spilledBeside('=GLM(A1:A4,B1:C4,"gaussian","log",FALSE)', rows(other));
      assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, COEFFICIENT_COLUMN), Math.LN2, SETTLED_TOLERANCE), `${other}: ${JSON.stringify(table[1])}`);
    });
  });

  it("fits Gaussian inverse outcomes near either end of the doubles", () => {
    FAR_OUTCOME_UNITS.forEach((unit) => {
      const table = spilledBeside(
        '=GLM(A1:A3,B1:B3,"gaussian","inverse",FALSE)',
        [1, 2, 3].map((k) => [k * unit, 1]),
      );
      assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, COEFFICIENT_COLUMN), 1 / (INVERSE_MEAN_FACTOR * unit)), `${unit}: ${JSON.stringify(table[1])}`);
      assert.ok(isNear(numberAt(table, SLOPE_ROW_ALONE, ERROR_COLUMN), 1 / (INVERSE_ERROR_FACTOR * unit)), `${unit}: ${JSON.stringify(table[1])}`);
    });
  });
});

describe("GLM's answers at the maximum", () => {
  it("answers a Gaussian inverse fit whose score is 0 to rounding, though its weights spread widely", () => {
    const table = spilledBeside('=GLM(A1:A4,B1:B4,"gaussian","inverse")', scaledRows(GAUSSIAN_INVERSE_OUTCOMES, UNIT_SCALE));
    const [intercept, slope] = [numberAt(table, INTERCEPT_ROW, COEFFICIENT_COLUMN), numberAt(table, SLOPE_ROW_WITH_CONSTANT, COEFFICIENT_COLUMN)];
    const terms = GAUSSIAN_INVERSE_OUTCOMES.map((y, x) => {
      const mean = 1 / (intercept + slope * x);
      return [-(y - mean) * mean * mean, -(y - mean) * mean * mean * x];
    });
    [0, 1].forEach((column) => {
      const [sum, size] = terms.reduce(([total, magnitude], term) => [total + (term[column] ?? 0), magnitude + Math.abs(term[column] ?? 0)], [0, 0]);
      assert.ok(Math.abs(sum) <= STATIONARY_SHARE * size, `column ${column}: ${sum} of ${size}`);
    });
  });
});

describe("the observed correction", () => {
  it("has observed parts only where a finite predictor reaches the family's edge", () => {
    assert.ok(observedFor("poisson", "identity", DEFAULT_ALPHA) && observedFor("binomial", "identity", DEFAULT_ALPHA));
    assert.ok(observedFor("negativebinomial", "identity", DEFAULT_ALPHA) && observedFor("binomial", "log", DEFAULT_ALPHA));
    assert.equal(observedFor("poisson", "log", DEFAULT_ALPHA), undefined);
    assert.equal(observedFor("binomial", "logit", DEFAULT_ALPHA), undefined);
    assert.equal(observedFor("gamma", "identity", DEFAULT_ALPHA), undefined);
    assert.equal(observedFor("gaussian", "identity", DEFAULT_ALPHA), undefined);
  });

  it("keeps the binomial's curvature finite at the edge, where Fisher's information is not", () => {
    const binomial = observedFor("binomial", "identity", DEFAULT_ALPHA);
    const nearOne = binomial?.terms(1, Math.log1p(-EDGE_MEAN), 1 - EDGE_MEAN, 1);
    assert.ok(Math.abs((nearOne?.curvature ?? 0) - 1) < LIMIT_TOLERANCE && Math.abs((nearOne?.score ?? 0) - 1) < LIMIT_TOLERANCE, JSON.stringify(nearOne));
    assert.deepEqual(observedFor("poisson", "identity", DEFAULT_ALPHA)?.terms(0, EDGE_MEAN, EDGE_MEAN, 1), { score: -1, curvature: 0 });
    assert.equal(observedFor("binomial", "log", DEFAULT_ALPHA)?.edgeDistance(-EDGE_MEAN), EDGE_MEAN);
    const farFromOne = observedFor("binomial", "log", DEFAULT_ALPHA)?.terms(0, FAR_PREDICTOR, Math.exp(FAR_PREDICTOR), 1);
    assert.ok((farFromOne?.score ?? 0) < 0 && (farFromOne?.curvature ?? 0) > 0, JSON.stringify(farFromOne));
    assert.ok((observedFor("negativebinomial", "identity", DEFAULT_ALPHA)?.terms(0, 1, 1, 1).curvature ?? 0) < 0);
  });
});

describe("the observed correction's acceptance", () => {
  it("tells a positive definite curvature from one that is not", () => {
    assert.equal(
      positiveDefinite([
        [2, 1],
        [1, 2],
      ]),
      true,
    );
    assert.equal(
      positiveDefinite([
        [1, 1],
        [1, 1],
      ]),
      false,
    );
    assert.equal(
      positiveDefinite([
        [1, 2],
        [2, 1],
      ]),
      false,
    );
    assert.equal(positiveDefinite([[-1]]), false);
    assert.equal(positiveDefinite([[Number.NaN]]), false);
  });

  it("accepts a settled correction and refuses one that moves, reaches the edge, or sits within rounding of it", () => {
    const edge = (value: number): number => value;
    assert.equal(correctionAccepted([{ coordinate: 1, correction: CORRECTION_SHARE / 2, rounding: 0 }], edge), true);
    assert.equal(correctionAccepted([{ coordinate: 1, correction: 2 * CORRECTION_SHARE, rounding: 0 }], edge), false);
    assert.equal(correctionAccepted([{ coordinate: EDGE_MEAN, correction: -EDGE_MEAN, rounding: EDGE_MEAN }], edge), false);
    assert.equal(correctionAccepted([{ coordinate: EDGE_MEAN, correction: 0, rounding: EDGE_MEAN }], edge), false);
    assert.equal(correctionAccepted([{ coordinate: 1, correction: Number.NaN, rounding: 0 }], edge), false);
    // A rounding allowance just under the room would otherwise admit a correction onto the edge.
    assert.equal(correctionAccepted([{ coordinate: 1, correction: -1, rounding: 1 - CORRECTION_SHARE / 2 }], edge), false);
  });

  it("carries each score sum's rounding through the inverse curvature onto each row", () => {
    const rounding = correctionRounding(
      [
        [1, 1],
        [0, 1],
      ],
      [
        [1, 0],
        [0, 1],
      ],
      [1, 1],
    );
    assert.equal(rounding.length, 2);
    assert.ok(
      rounding.every((value) => value > 0 && value < UNIT_SUM_ROUNDING),
      JSON.stringify(rounding),
    );
  });
});

describe("a move that raises the likelihood", () => {
  it("takes a gain, or a rising end slope only where the likelihood is concave", () => {
    assert.equal(moveRises(false, -1, 1), true);
    assert.equal(moveRises(true, 0, 0), true);
    assert.equal(moveRises(false, 1, 0), false);
    assert.equal(moveRises(true, -1, -1), false);
    assert.equal(moveRises(true, Number.NaN, Number.NaN), false);
  });
});

describe("each row's gain from a small move", () => {
  it("keeps the second-order gain a log ratio or a predictor difference would round away", () => {
    const [mean, move] = [1e6, 1e-6];
    const secondOrder = (-move * move) / (2 * mean);
    const poisson = observedFor("poisson", "identity", DEFAULT_ALPHA)?.gain(mean, { eta: mean, mean }, move, 1) ?? 0;
    assert.ok(isNear(poisson, secondOrder, SMALL_MOVE_TOLERANCE), String(poisson));
    const negativeBinomial = observedFor("negativebinomial", "identity", NEAR_POISSON_ALPHA)?.gain(mean, { eta: mean, mean }, move, 1) ?? 0;
    assert.ok(negativeBinomial < 0 && negativeBinomial > 2 * secondOrder, String(negativeBinomial));
  });
});

describe("a linear predictor's rounding", () => {
  it("allows a few ulps of every term", () => {
    assert.equal(predictorRounding([1, 2], [3, -4]), 4 * Number.EPSILON * 11);
    assert.equal(predictorRounding([1, 2], [3]), 4 * Number.EPSILON * 3);
  });
});
