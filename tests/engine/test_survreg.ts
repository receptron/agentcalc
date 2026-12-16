// SURVREG, which Excel and Google Sheets do not have, against lifelines' WeibullAFTFitter, LogNormalAFTFitter and
// LogLogisticAFTFitter (fixtures/survreg-reference.json, from tests/tools/generate_survreg_reference.py). lifelines
// minimises by quasi-Newton or Newton-CG to its own tolerance, so the two agree to that tolerance (AGREEMENT), not to rounding.
// Then the laws' derivatives, the argument rules both ways, and generated properties, which print their seed;
// rerun them with SURVREG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { erfc } from "../../src/engine/functions/engineering-math.ts";
import { DISTRIBUTIONS, ERROR_LAWS, type Distribution } from "../../src/engine/functions/survreg-laws.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

/** How closely lifelines' fit is expected to match: relative, per quantity. */
interface Agreement {
  coefficient: number;
  error: number;
  likelihood: number;
  median: number;
}

// lifelines stops its minimisers to their own tolerances. On the log-logistic's flat likelihood even Newton-CG
// restarted stops short (by up to about a part in a thousand in a coefficient), and lifelines' own formula is
// higher at SURVREG's answer than at its own; there the log-likelihood must be no lower than lifelines'.
const AGREEMENT: Record<Distribution, Agreement> = {
  weibull: { coefficient: 1e-5, error: 1e-5, likelihood: 1e-10, median: 1e-4 },
  lognormal: { coefficient: 1e-5, error: 1e-5, likelihood: 1e-10, median: 1e-4 },
  loglogistic: { coefficient: 2e-3, error: 1e-3, likelihood: 1e-6, median: 2e-3 },
};
// Rounding in a normal tail, the engine's against erfc's.
const TAIL_ROUNDING = 1e-12;
// 1e-321 is stored to about three digits, and the log differences of durations 1e-14 apart to about two.
const SUBNORMAL_ROUNDING = 1e-4;
// A move in a parameter that must lower the likelihood at a maximum, yet stay above its rounding.
const NUDGE = 1e-6;
// A slope whose standard error is 1e5 moves the likelihood by less than its rounding over a step of 1e-6.
const FLAT_SLOPE_NUDGE = 0.1;
// A spread of 1e-12 is known to a part in 1e4 of itself once the durations round to doubles.
const RATIO_LOG_SIGMA = 1e-4;
// Below this a p is subnormal and keeps only an absolute precision.
const SMALLEST_NORMAL = 2 ** -1022;
// Rounding in a log-likelihood summed over the subjects.
const LIKELIHOOD_ROUNDING = 1e-12;
// The same maximum reached from different starts.
const SAME_MAXIMUM = 1e-8;
const HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"];
const SHAPE_NAMES: Record<Distribution, string> = { weibull: "log(rho)", lognormal: "log(sigma)", loglogistic: "log(beta)" };

interface SurvregCase {
  distribution: Distribution;
  durations: number[];
  events: number[];
  covariates: number[][];
  coefficients: number[];
  standard_errors: number[];
  z: number[];
  p: number[];
  lower: number[];
  upper: number[];
  log_likelihood: number;
  aic: number;
  medians: number[];
}

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isDistribution = (value: unknown): value is Distribution => DISTRIBUTIONS.some((name) => name === value);
const isSurvregCase = (value: unknown): value is SurvregCase =>
  isObject(value) &&
  isDistribution(field(value, "distribution")) &&
  isNumbers(field(value, "durations")) &&
  isNumbers(field(value, "events")) &&
  isMatrix(field(value, "covariates")) &&
  isNumbers(field(value, "coefficients")) &&
  ["standard_errors", "z", "p", "lower", "upper"].every((name) => isNumbers(field(value, name))) &&
  isNumbers(field(value, "medians")) &&
  typeof field(value, "log_likelihood") === "number" &&
  typeof field(value, "aic") === "number";

const cases = referenceCases("survreg-reference.json", isSurvregCase);

const LETTER_A = 65;
const columnLetter = (index: number): string => String.fromCodePoint(LETTER_A + index);

/** Durations in A, events in B, covariates from C. */
function sheetOf(durations: readonly StoredCellValue[], events: readonly StoredCellValue[], covariates: readonly (readonly StoredCellValue[])[]) {
  const n = durations.length;
  const k = covariates[0]?.length ?? 0;
  const rows = durations.map((duration, r): StoredCellValue[] => [duration, events[r] ?? "", ...(covariates[r] ?? [])]);
  return { rows, args: `A1:A${n}, B1:B${n}, C1:${columnLetter(k + 1)}${n}` };
}

const numberAt = (table: CellValue[][], row: number, col: number): number => {
  const cell = table[row]?.[col];
  assert.equal(typeof cell, "number", `cell ${row},${col} is ${String(cell)}`);
  return typeof cell === "number" ? cell : Number.NaN;
};

const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${label}: ${actual} vs ${expected}`);

describe("SURVREG against lifelines' AFT fitters", () => {
  cases.forEach((reference, index) => {
    const { rows, args } = sheetOf(reference.durations, reference.events, reference.covariates);
    const formula = `=SURVREG(${args}, "${reference.distribution}")`;
    const label = `case ${index}: ${reference.distribution}, ${reference.durations.length} rows, ${reference.covariates[0]?.length ?? 0} covariates`;
    it(`${label}: summary`, () => {
      const table = spilledBeside(formula, rows);
      const k = reference.coefficients.length;
      assert.deepEqual(table[0], [reference.distribution, ...HEADER]);
      assert.deepEqual(
        table.slice(k - 2, k + 1).map((row) => row[0]),
        [`x${k - 2}`, "Intercept", SHAPE_NAMES[reference.distribution]],
      );
      const agreement = AGREEMENT[reference.distribution];
      reference.coefficients.forEach((value, j) => {
        near(numberAt(table, j + 1, 1), value, agreement.coefficient, `coef ${j}`);
        near(numberAt(table, j + 1, 2), reference.standard_errors[j] ?? Number.NaN, agreement.error, `se ${j}`);
        const inference = agreement.coefficient + agreement.error;
        [reference.z, reference.p, reference.lower, reference.upper].forEach((column, offset) =>
          near(numberAt(table, j + 1, offset + 3), column[j] ?? Number.NaN, inference, `${HEADER[offset + 2] ?? ""} ${j}`),
        );
        const z = numberAt(table, j + 1, 3);
        const p = numberAt(table, j + 1, 4);
        assert.ok(Math.abs(p - erfc(Math.abs(z) / Math.SQRT2)) <= TAIL_ROUNDING * Math.max(p, SMALLEST_NORMAL), `p ${j}: ${p} for z ${z}`);
      });
      assert.equal(table[k + 1]?.[0], "Log-likelihood");
      const logLikelihood = numberAt(table, k + 1, 1);
      near(logLikelihood, reference.log_likelihood, agreement.likelihood, "log-likelihood");
      const floor = reference.log_likelihood - LIKELIHOOD_ROUNDING * Math.max(1, Math.abs(reference.log_likelihood));
      assert.ok(logLikelihood >= floor, `log-likelihood ${logLikelihood} below lifelines' ${reference.log_likelihood}`);
      assert.equal(table[k + 2]?.[0], "AIC");
      near(numberAt(table, k + 2, 1), reference.aic, agreement.likelihood, "AIC");
    });
    it(`${label}: predicted medians`, () => {
      const column = spilledColumnBeside(`=SURVREG(${args}, "${reference.distribution}", "predict")`, rows);
      const { median: tolerance } = AGREEMENT[reference.distribution];
      reference.medians.forEach((median, r) => near(Number(column[r]), median, tolerance, `median ${r}`));
    });
  });
});

// A step this small leaves the central difference's error below the tolerance it is checked to.
const STEP = 1e-5;
const DIFFERENCE_TOLERANCE = 1e-6;
const SIDES: readonly ("event" | "censored")[] = ["event", "censored"];

describe("survreg-laws", () => {
  const points = [-30, -8, -2, -0.5, 0, 0.3, 1, 2.5, 6];
  DISTRIBUTIONS.forEach((distribution) => {
    const law = ERROR_LAWS[distribution];
    SIDES.forEach((side) => {
      it(`${distribution} ${side}: the slopes are the derivatives of the value`, () => {
        points.forEach((u) => {
          const at = (v: number) => law[side](v);
          const first = (at(u + STEP).value - at(u - STEP).value) / (2 * STEP);
          const second = (at(u + STEP).first - at(u - STEP).first) / (2 * STEP);
          near(at(u).first, first, DIFFERENCE_TOLERANCE, `${u} first`);
          near(at(u).second, second, DIFFERENCE_TOLERANCE, `${u} second`);
        });
      });
    });
    it(`${distribution}: the median halves the survival`, () => {
      near(Math.exp(law.censored(law.median).value), 0.5, 1e-15, "survival at the median");
    });
  });

  it("keeps the normal survival's slopes finite far into the upper tail, where Q underflows", () => {
    const far = ERROR_LAWS.lognormal.censored(40);
    assert.ok(Number.isFinite(far.value) && far.value < -800);
    near(far.first, -40.0249, 1e-5, "Mills ratio");
    assert.ok(far.second < 0 && far.second > -1);
  });
});

/** A small cohort with overlap between the covariate and the durations. */
const SMALL = {
  durations: [5, 8, 3, 12, 7, 9, 4, 15, 6, 10, 2, 11],
  events: [1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1],
  covariates: [[1.2], [0.4], [1.9], [0.1], [1.5], [0.7], [0.2], [-0.3], [1.1], [0.5], [2.2], [0.9]],
};

// A sheet with nothing for a formula that takes all its data inline.
const ALONE: StoredCellValue[][] = [[""]];

const firstCell = (formula: string, rows: StoredCellValue[][]): string => String(spilledBeside(formula, rows)[0]?.[0] ?? "");

describe("the argument rules", () => {
  const { rows, args } = sheetOf(SMALL.durations, SMALL.events, SMALL.covariates);
  const withRow = (row: StoredCellValue[]): StoredCellValue[][] => [row, ...rows.slice(1)];

  it("fits the Weibull by default and reads the distribution and part without regard to case", () => {
    const table = spilledBeside(`=SURVREG(${args})`, rows);
    assert.deepEqual(spilledBeside(`=SURVREG(${args}, "WEIBULL", "Summary")`, rows), table);
    assert.equal(table[0]?.[0], "weibull");
    assert.equal(table.length, 1 + 3 + 2);
  });

  it("leaves a subject with a blank cell out of the fit, and predicts it unless a covariate is blank", () => {
    const whole = spilledBeside(`=SURVREG(${args}, "lognormal")`, rows);
    const gapped = [...rows.slice(0, 3), ["", "", 1], [4, 1, ""], ...rows.slice(3)];
    const range = "A1:A14, B1:B14, C1:C14";
    assert.deepEqual(spilledBeside(`=SURVREG(${range}, "lognormal")`, gapped), whole);
    const predicted = spilledColumnBeside(`=SURVREG(${range}, "lognormal", "predict")`, gapped);
    assert.equal(predicted.length, 14);
    assert.equal(typeof predicted[3], "number");
    assert.equal(predicted[4], "");
  });

  it("predicts a longer median where the covariate's coefficient lengthens the time", () => {
    const slope = numberAt(spilledBeside(`=SURVREG(${args}, "loglogistic")`, rows), 1, 1);
    const predicted = spilledColumnBeside(`=SURVREG(${args}, "loglogistic", "predict")`, rows);
    const [atLargerX, atSmallerX] = [10, 2].map((r) => Number(predicted[r]));
    assert.equal((atLargerX ?? 0) > (atSmallerX ?? 0), slope > 0, `slope ${slope}`);
  });

  it("answers the errors of its arguments", () => {
    const expectations: [string, StoredCellValue[][], string][] = [
      [`=SURVREG(${args}, "gamma")`, rows, "#VALUE!"],
      [`=SURVREG(${args}, , "median")`, rows, "#VALUE!"],
      [`=SURVREG(${args})`, withRow([0, 1, 0.5]), "#NUM!"],
      [`=SURVREG(${args})`, withRow([-1, 1, 0.5]), "#NUM!"],
      [`=SURVREG(${args})`, withRow([5, 2, 0.5]), "#VALUE!"],
      [`=SURVREG(${args})`, withRow([5, 1, "high"]), "#VALUE!"],
      [`=SURVREG(${args})`, withRow(["five", 1, 0.5]), "#VALUE!"],
      [`=SURVREG(${args})`, withRow([5, 1, "=NA()"]), "#N/A"],
      [`=SURVREG(${args}, "gamma")`, withRow([5, 1, "=NA()"]), "#N/A"],
      [`=SURVREG(${args}, "gamma")`, withRow([0, 1, 0.5]), "#NUM!"],
      ["=SURVREG(A1:A12, B1:B11, C1:C12)", rows, "#N/A"],
      ["=SURVREG(A1:A12, B1:B12, C1:C11)", rows, "#N/A"],
    ];
    expectations.forEach(([formula, data, expected]) => assert.equal(firstCell(formula, data), expected, formula));
  });
});

describe("the fits with no answer", () => {
  const { rows, args } = sheetOf(SMALL.durations, SMALL.events, SMALL.covariates);

  it("answers #DIV/0! with no event, and #NUM! where the fit has no maximum or the covariates are not identified", () => {
    const censored = rows.map((row) => [row[0] ?? 0, 0, row[2] ?? 0]);
    assert.equal(firstCell(`=SURVREG(${args})`, censored), "#DIV/0!");
    const equal = rows.map((row) => [7, 1, row[2] ?? 0]);
    DISTRIBUTIONS.forEach((distribution) => assert.equal(firstCell(`=SURVREG(${args}, "${distribution}")`, equal), "#NUM!", distribution));
    const constant = rows.map((row) => [row[0] ?? 0, row[1] ?? 0, 3]);
    assert.equal(firstCell(`=SURVREG(${args})`, constant), "#NUM!");
    const twice = sheetOf(
      SMALL.durations,
      SMALL.events,
      SMALL.covariates.map(([x = 0]) => [x, 2 * x]),
    );
    assert.equal(firstCell(`=SURVREG(${twice.args})`, twice.rows), "#NUM!");
  });

  it("answers #NUM! for a covariate that separates a censored subject, whatever its units", () => {
    [1, 1e12].forEach((far) => {
      const separated: StoredCellValue[][] = [
        [Math.exp(-1), 1, 0],
        [Math.E, 1, 0],
        [1, 0, far],
      ];
      assert.equal(firstCell(`=SURVREG(A1:A3, B1:B3, C1:C3, "lognormal")`, separated), "#NUM!", `covariate ${far}`);
    });
  });
});

describe("data far from the usual scale", () => {
  it("fits a covariate far from 0 as it fits the same covariate centred", () => {
    const OFFSET = 1e6;
    const data: StoredCellValue[][] = [1, 4, 1, 4].map((duration, r) => [duration, 1, OFFSET + (r < 2 ? -1 : 1)]);
    const table = spilledBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal")`, data);
    near(numberAt(table, 1, 1), 0, SAME_MAXIMUM, "slope");
    near(numberAt(table, 2, 1), Math.LN2, SAME_MAXIMUM, "intercept");
    near(numberAt(table, 3, 1), Math.log(Math.LN2), SAME_MAXIMUM, "log(sigma)");
    spilledColumnBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal", "predict")`, data).forEach((median) => near(Number(median), 2, SAME_MAXIMUM, "median"));
  });

  it("fits durations far from 1 as it fits the same durations rescaled", () => {
    const BIG = 1e6;
    const near1 = spilledBeside(`=SURVREG({1;1.00001;1;1.00001}, {1;1;1;1}, {0;0;1;1}, "lognormal")`, ALONE);
    const far = spilledBeside(`=SURVREG({${BIG};${BIG + 10};${BIG};${BIG + 10}}, {1;1;1;1}, {0;0;1;1}, "lognormal")`, ALONE);
    near(numberAt(far, 1, 1), 0, SAME_MAXIMUM, "slope");
    near(numberAt(far, 2, 1), numberAt(near1, 2, 1) + Math.log(BIG), SAME_MAXIMUM, "intercept");
    near(numberAt(far, 3, 1), numberAt(near1, 3, 1), SAME_MAXIMUM, "log(sigma)");
    near(numberAt(far, 4, 1), numberAt(near1, 4, 1) - 4 * Math.log(BIG), SAME_MAXIMUM, "log-likelihood");
  });

  it("settles the Weibull where a few durations stand far out from the rest", () => {
    const ROWS = 5000;
    const data: StoredCellValue[][] = Array.from({ length: ROWS }, (_, r) => [r < 2 ? 2 : 1, 1, r % 2]);
    const table = spilledBeside(`=SURVREG(A1:A${ROWS}, B1:B${ROWS}, C1:C${ROWS})`, data);
    assert.ok(Math.abs(numberAt(table, 1, 1)) < 1e-3, `slope ${String(table[1]?.[1])}`);
    assert.equal(typeof table[3]?.[1], "number");
  });

  it("predicts from a covariate far from 0 without its offset cancelling against the intercept", () => {
    const OFFSET = 1e15;
    const data: StoredCellValue[][] = [1, 4, 4, 16].map((duration, r) => [duration, 1, OFFSET + (r < 2 ? 0 : 1)]);
    const answer = spilledColumnBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal", "predict")`, data);
    [2, 2, 8, 8].forEach((median, r) => near(Number(answer[r]), median, SAME_MAXIMUM, `median ${r}`));
  });

  it("keeps every standard error finite where only one of them is huge", () => {
    const TINY = 1e-155;
    const table = spilledBeside(`=SURVREG({1;4;4;16}, {1;1;1;1}, {0;0;${TINY};${TINY}}, "lognormal")`, ALONE);
    near(numberAt(table, 1, 2), Math.LN2 / TINY, SAME_MAXIMUM, "slope error");
    [2, 3].forEach((row) => assert.equal(typeof table[row]?.[2], "number", `row ${row}`));
    near(numberAt(table, 3, 2), Math.SQRT1_2 / 2, SAME_MAXIMUM, "log(sigma) error");
  });
});

describe("magnitudes and tight fits", () => {
  it("fits covariates of any magnitude, the slope scaling inversely", () => {
    [1e200, 1e-200].forEach((size) => {
      const data: StoredCellValue[][] = [1, 4, 4, 16].map((duration, r) => [duration, 1, r < 2 ? 0 : size]);
      const table = spilledBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal")`, data);
      near(numberAt(table, 1, 1) * size, 2 * Math.LN2, SAME_MAXIMUM, `${size} slope`);
      near(numberAt(table, 2, 1), Math.LN2, SAME_MAXIMUM, `${size} intercept`);
      const medians = spilledColumnBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal", "predict")`, data);
      [2, 2, 8, 8].forEach((median, r) => near(Number(medians[r]), median, SAME_MAXIMUM, `${size} median ${r}`));
    });
  });

  it("fits a strong effect with a tight spread, as least squares does for uncensored log-normal times", () => {
    const STEP = 1.000001;
    const data: StoredCellValue[][] = [1, STEP, 4, 4 * STEP].map((duration, r) => [duration, 1, r < 2 ? 0 : 1]);
    const table = spilledBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal")`, data);
    near(numberAt(table, 1, 1), Math.log(4), SAME_MAXIMUM, "slope");
    near(numberAt(table, 3, 1), Math.log(Math.log(STEP) / 2), SAME_MAXIMUM, "log(sigma)");
  });

  it("keeps the differences of durations far from 1", () => {
    const BIG = 1e50;
    const RATIO = 1.00000000000001;
    // The ratio is a few units in the last place of 1e50, so log σ carries that rounding.
    const RATIO_ROUNDING = 1e-3;
    const fitted = (scale: number) => {
      const data: StoredCellValue[][] = [1, RATIO, 1, RATIO].map((ratio, r) => [ratio * scale, 1, r < 2 ? 0 : 1]);
      return spilledBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal")`, data);
    };
    const [unit, far] = [fitted(1), fitted(BIG)];
    near(numberAt(far, 2, 1), numberAt(unit, 2, 1) + Math.log(BIG), SAME_MAXIMUM, "intercept");
    near(numberAt(far, 3, 1), numberAt(unit, 3, 1), RATIO_ROUNDING, "log(sigma)");
  });
});

describe("rounding, row order and censoring", () => {
  it("refuses durations on an exact line, where σ runs to 0", () => {
    DISTRIBUTIONS.forEach((distribution) => assert.equal(formulaValue(`=SURVREG({1;2;4;8}, {1;1;1;1}, {0;1;2;3}, "${distribution}")`), "#NUM!", distribution));
  });

  it("predicts the same medians whichever duration comes first", () => {
    const ROOT = Math.sqrt(1e15);
    ["{1e15;1;1e15;1}", "{1;1e15;1;1e15}"].forEach((durations) => {
      const medians = spilledColumnBeside(`=SURVREG(${durations}, {1;1;1;1}, {0;0;1;1}, "lognormal", "predict")`, ALONE);
      medians.forEach((median, r) => near(Number(median), ROOT, SAME_MAXIMUM, `${durations} median ${r}`));
    });
    const far = spilledColumnBeside(`=SURVREG({1e18;1;1e18;1}, {1;1;1;1}, {0;0;1;1}, "lognormal", "predict")`, ALONE);
    near(Number(far[0]), 1e9, SAME_MAXIMUM, "1e18 median");
  });

  it("fits a tight spread of events beside early censoring", () => {
    const table = spilledBeside(`=SURVREG({1;1.00001;1;1.00001;0.1;0.1}, {1;1;1;1;0;0}, {0;0;1;1;0;1}, "lognormal")`, ALONE);
    near(numberAt(table, 1, 1), 0, SAME_MAXIMUM, "slope");
    near(numberAt(table, 2, 1), Math.log(1.00001) / 2, SAME_MAXIMUM, "intercept");
    near(numberAt(table, 3, 1), Math.log(Math.log(1.00001) / 2), SAME_MAXIMUM, "log(sigma)");
  });

  it("fits a tight spread of events beside early censoring in one group only", () => {
    const table = spilledBeside(`=SURVREG({1;1.000001;1;1.000001;0.1}, {1;1;1;1;0}, {0;0;1;1;0}, "lognormal")`, ALONE);
    near(numberAt(table, 1, 1), 0, SAME_MAXIMUM, "slope");
    near(numberAt(table, 3, 1), Math.log(Math.log(1.000001) / 2), SAME_MAXIMUM, "log(sigma)");
  });
});

describe("the line taken out of the log times", () => {
  it("fits a covariate that only censored subjects vary, censored on both sides", () => {
    DISTRIBUTIONS.forEach((distribution) => {
      const table = spilledBeside(`=SURVREG({1;2;5;5}, {1;1;0;0}, {0;0;1;-1}, "${distribution}")`, ALONE);
      near(numberAt(table, 1, 1), 0, SAME_MAXIMUM, `${distribution} slope, by symmetry`);
    });
  });

  it("leaves the fit unchanged beside a censored subject far below and far out", () => {
    const events = spilledBeside(`=SURVREG({1;4;1.0001;4.0004}, {1;1;1;1}, {0;0;1;1}, "lognormal")`, ALONE);
    const beside = spilledBeside(`=SURVREG({1;4;1.0001;4.0004;1}, {1;1;1;1;0}, {0;0;1;1;1000000}, "lognormal")`, ALONE);
    [1, 2, 3].forEach((row) => near(numberAt(beside, row, 1), numberAt(events, row, 1), SAME_MAXIMUM, `row ${row}`));
  });

  it("fits residuals far below 1e-12 of the log times", () => {
    const STEP = 1.000000000001;
    const data: StoredCellValue[][] = [1, STEP, 4, 4 * STEP].map((duration, r) => [duration, 1, r < 2 ? 0 : 1]);
    const table = spilledBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal")`, data);
    near(numberAt(table, 1, 1), Math.log(4), SAME_MAXIMUM, "slope");
    near(numberAt(table, 3, 1), Math.log(Math.log(STEP) / 2), RATIO_LOG_SIGMA, "log(sigma)");
  });

  it("fits an unbalanced covariate beside an offset its mean cannot carry", () => {
    const OFFSET = 1e15;
    const fitted = (offset: number) => {
      const data: StoredCellValue[][] = [1, 1.000001, 4].map((duration, r) => [duration, 1, offset + (r < 2 ? 0 : 1)]);
      return spilledBeside(`=SURVREG(A1:A3, B1:B3, C1:C3, "lognormal")`, data);
    };
    const [centred, far] = [fitted(0), fitted(OFFSET)];
    near(numberAt(far, 1, 1), numberAt(centred, 1, 1), SAME_MAXIMUM, "slope");
    near(numberAt(far, 3, 1), numberAt(centred, 3, 1), SAME_MAXIMUM, "log(sigma)");
  });
});

/** The log-normal log-likelihood at (β, β₀, log σ), one covariate. */
function logNormalLikelihood(
  durations: readonly number[],
  events: readonly number[],
  xs: readonly number[],
  [slope = 0, intercept = 0, logSigma = 0]: readonly number[],
): number {
  const sigma = Math.exp(logSigma);
  return durations.reduce((sum, duration, i) => {
    const z = (Math.log(duration) - slope * (xs[i] ?? 0) - intercept) / sigma;
    const share = events[i] ? -(z * z) / 2 - Math.log(Math.sqrt(2 * Math.PI) * sigma * duration) : Math.log(erfc(z / Math.SQRT2) / 2);
    return sum + share;
  }, 0);
}

describe("Newton settling where the start is far from the answer", () => {
  it("fits four events beside a censored subject far below, as the events alone", () => {
    const table = spilledBeside(`=SURVREG({1;4;4;16;1}, {1;1;1;1;0}, {0;0;1;1;1e12}, "lognormal")`, ALONE);
    near(numberAt(table, 1, 1), Math.log(4), SAME_MAXIMUM, "slope");
    near(numberAt(table, 2, 1), Math.LN2, SAME_MAXIMUM, "intercept");
    near(numberAt(table, 3, 1), Math.log(Math.LN2), SAME_MAXIMUM, "log(sigma)");
    const STEP = 1.000000000001;
    const tight = spilledBeside(`=SURVREG({1;${STEP};1;${STEP};0.1}, {1;1;1;1;0}, {0;0;1;1;0}, "lognormal")`, ALONE);
    near(numberAt(tight, 3, 1), Math.log(Math.log(STEP) / 2), RATIO_LOG_SIGMA, "tight log(sigma)");
  });

  it("settles at a stationary point beside a censored subject far above", () => {
    const [durations, events, xs] = [
      [1, 1.000001, 1, 1.000001, 10],
      [1, 1, 1, 1, 0],
      [0, 0, 1, 1, 0],
    ];
    const table = spilledBeside(`=SURVREG({${durations.join(";")}}, {${events.join(";")}}, {${xs.join(";")}}, "lognormal")`, ALONE);
    const fitted = [1, 2, 3].map((row) => numberAt(table, row, 1));
    const best = logNormalLikelihood(durations, events, xs, fitted);
    near(numberAt(table, 4, 1), best, SAME_MAXIMUM, "log-likelihood");
    fitted.forEach((_, j) =>
      [-1, 1].forEach((sign) => {
        const moved = fitted.map((value, h) => (h === j ? value + sign * NUDGE : value));
        assert.ok(logNormalLikelihood(durations, events, xs, moved) < best, `parameter ${j} nudged ${sign}`);
      }),
    );
  });

  it("settles where a censored subject has a far larger covariate than the events", () => {
    const [durations, events, xs] = [
      [1, 4, 1, 4, 1],
      [1, 1, 1, 1, 0],
      [0, 0, 1e-6, 1e-6, 1],
    ];
    const table = spilledBeside(`=SURVREG({${durations.join(";")}}, {${events.join(";")}}, {${xs.join(";")}}, "lognormal")`, ALONE);
    const fitted = [1, 2, 3].map((row) => numberAt(table, row, 1));
    const best = logNormalLikelihood(durations, events, xs, fitted);
    near(numberAt(table, 4, 1), best, SAME_MAXIMUM, "log-likelihood at the fit");
    fitted.forEach((_, j) =>
      [-1, 1].forEach((sign) => {
        const moved = fitted.map((value, h) => (h === j ? value + sign * (j === 0 ? FLAT_SLOPE_NUDGE : NUDGE) : value));
        assert.ok(logNormalLikelihood(durations, events, xs, moved) < best, `parameter ${j} nudged ${sign}`);
      }),
    );
  });
});

describe("censored subjects far from the events", () => {
  it("keeps the events' tight spread beside a censored duration far below", () => {
    const STEP = 1.000000000001;
    const four = spilledBeside(`=SURVREG({1;${STEP};1;${STEP}}, {1;1;1;1}, {-1;-1;1;1}, "lognormal")`, ALONE);
    const beside = spilledBeside(`=SURVREG({1;${STEP};1;${STEP};1e-30}, {1;1;1;1;0}, {-1;-1;1;1;0}, "lognormal")`, ALONE);
    [1, 2, 3].forEach((row) => near(numberAt(beside, row, 1), numberAt(four, row, 1), SAME_MAXIMUM, `row ${row}`));
    const first = spilledBeside(`=SURVREG({1e-30;1;${STEP};1;${STEP}}, {0;1;1;1;1}, {0;-1;-1;1;1}, "lognormal")`, ALONE);
    [1, 2, 3].forEach((row) => near(numberAt(first, row, 1), numberAt(four, row, 1), SAME_MAXIMUM, `censored first, row ${row}`));
  });

  it("scales tied events by the subjects censored just above them, not by early censoring", () => {
    DISTRIBUTIONS.forEach((distribution) => {
      const without = spilledBeside(`=SURVREG({1;1;1;1;1.000001}, {1;1;1;1;0}, {-1;-1;1;1;0}, "${distribution}")`, ALONE);
      const beside = spilledBeside(`=SURVREG({1;1;1;1;1.000001;0.1}, {1;1;1;1;0;0}, {-1;-1;1;1;0;0}, "${distribution}")`, ALONE);
      [1, 2, 3, 4].forEach((row) => near(numberAt(beside, row, 1), numberAt(without, row, 1), SAME_MAXIMUM, `${distribution} row ${row}`));
    });
  });

  it("predicts beside covariates at the largest number as beside their units", () => {
    const unit = spilledColumnBeside(`=SURVREG({1;4;4;16}, {1;1;1;1}, {-1;-1;1;1}, "lognormal", "predict")`, ALONE);
    const huge = spilledColumnBeside(`=SURVREG({1;4;4;16}, {1;1;1;1}, {-1e308;-1e308;1e308;1e308}, "lognormal", "predict")`, ALONE);
    unit.forEach((median, r) => near(Number(huge[r]), Number(median), SAME_MAXIMUM, `median ${r}`));
  });

  it("fits beside censored subjects far below and far above the events' line", () => {
    const four = spilledBeside(`=SURVREG({1;4;4;16}, {1;1;1;1}, {0;0;1;1}, "lognormal")`, ALONE);
    const below = spilledBeside(`=SURVREG({1;4;4;16;1}, {1;1;1;1;0}, {0;0;1;1;1e50}, "lognormal")`, ALONE);
    [1, 2, 3, 4].forEach((row) => near(numberAt(below, row, 1), numberAt(four, row, 1), SAME_MAXIMUM, `1e50 row ${row}`));
    const [durations, events, xs] = [
      [1, 4, 4, 16, 2, 8],
      [1, 1, 1, 1, 0, 0],
      [-1, -1, 1, 1, -1e6, 1e6],
    ];
    const table = spilledBeside(`=SURVREG({${durations.join(";")}}, {${events.join(";")}}, {${xs.join(";")}}, "lognormal")`, ALONE);
    const fitted = [1, 2, 3].map((row) => numberAt(table, row, 1));
    near(numberAt(table, 4, 1), logNormalLikelihood(durations, events, xs, fitted), SAME_MAXIMUM, "log-likelihood at the fit");
    fitted.forEach((_, j) =>
      [-1, 1].forEach((sign) => {
        const moved = fitted.map((value, h) => (h === j ? value + sign * NUDGE * (j === 0 ? 1e-6 : 1) : value));
        assert.ok(logNormalLikelihood(durations, events, xs, moved) < numberAt(table, 4, 1), `parameter ${j} nudged ${sign}`);
      }),
    );
  });
});

describe("spreads at the ends of the doubles", () => {
  it("keeps a slope exact where rescaling would leave its covariate's spread subnormal", () => {
    const TINY = 1e-321;
    const rows: [number, number][] = [
      [1, 0],
      [1.00000000000001, 0],
      [1.00000000000003, TINY],
      [1.00000000000004, TINY],
      [1.00000000000001, 0],
      [1.00000000000004, TINY],
    ];
    const data: StoredCellValue[][] = rows.map(([duration, x]) => [duration, 1, x]);
    const table = spilledBeside(`=SURVREG(A1:A6, B1:B6, C1:C6, "lognormal")`, data);
    const meanLog = (group: number): number => {
      const logs = rows.filter(([, x]) => x === group).map(([duration]) => Math.log(duration));
      return logs.reduce((sum, value) => sum + value, 0) / logs.length;
    };
    near(numberAt(table, 1, 1), (meanLog(TINY) - meanLog(0)) / TINY, SUBNORMAL_ROUNDING, "slope");
  });

  it("refuses durations near the largest number on an exact geometric line", () => {
    ["1e232;1.5e232;2.25e232", `${2 ** 764};${1.5 * 2 ** 764};${2.25 * 2 ** 764}`].forEach((durations) =>
      assert.equal(formulaValue(`=SURVREG({${durations}}, {1;1;1}, {0;1;2}, "lognormal")`), "#NUM!", durations),
    );
  });

  it("refuses durations on an exact line in one of two covariates", () => {
    DISTRIBUTIONS.forEach((distribution) =>
      assert.equal(formulaValue(`=SURVREG({1;2;4;8}, {1;1;1;1}, {0,0;1,6;2,13;3,18}, "${distribution}")`), "#NUM!", distribution),
    );
  });
});

describe("covariates near the largest number", () => {
  it("scales covariates of mixed sign whose deviations overflow, and slope errors near the largest number", () => {
    const medians = spilledColumnBeside(`=SURVREG({2;1;2;4}, {1;1;1;1}, {-1.5e308;1.5e308;1.5e308;1.5e308}, "lognormal", "predict")`, ALONE);
    medians.forEach((median, r) => near(Number(median), 2, SAME_MAXIMUM, `median ${r}`));
    const TINY = 4e-308;
    const fitted = (size: number) => {
      const data: StoredCellValue[][] = [0, 0, 0, 0, 1, 1, 1, 1].map((group, r) => [r % 2 === 0 ? 1 : 10000, 1, group * size]);
      return spilledBeside(`=SURVREG(A1:A8, B1:B8, C1:C8, "lognormal")`, data);
    };
    near(numberAt(fitted(TINY), 1, 2) * TINY, numberAt(fitted(1), 1, 2), SAME_MAXIMUM, "slope error");
  });

  it("predicts a held-out covariate whose distance from the centre overflows", () => {
    const data: StoredCellValue[][] = [
      [1, 1, 1e308],
      [4, 1, 1e308],
      [4, 1, 1.5e308],
      [16, 1, 1.5e308],
      ["", "", -1e308],
    ];
    const medians = spilledColumnBeside(`=SURVREG(A1:A5, B1:B5, C1:C5, "lognormal", "predict")`, data);
    [2, 2, 8, 8, 2 ** -7].forEach((median, r) => near(Number(medians[r]), median, SAME_MAXIMUM, `median ${r}`));
  });

  it("keeps the intercept's error finite beside a covariate near the largest number", () => {
    const table = spilledBeside(`=SURVREG({1;10000;1;10000}, {1;1;1;1}, {0;0;1e308;1e308}, "lognormal")`, ALONE);
    near(numberAt(table, 2, 2), Math.log(100) / Math.SQRT2, SAME_MAXIMUM, "intercept error");
    [3, 4, 5, 6].forEach((column) => assert.equal(typeof table[2]?.[column], "number", `column ${column}`));
    const strong = spilledBeside(`=SURVREG({1;2;10000;20000}, {1;1;1;1}, {0;0;1e308;1e308}, "lognormal")`, ALONE);
    near(numberAt(strong, 2, 1), Math.log(2) / 2, SAME_MAXIMUM, "intercept beside a strong effect");
  });

  it("predicts a far held-out covariate that has no effect", () => {
    const TINY = 1e-100;
    const data: StoredCellValue[][] = [
      [1, 1, -TINY],
      [4, 1, -TINY],
      [1, 1, TINY],
      [4, 1, TINY],
      ["", "", 1e250],
    ];
    const medians = spilledColumnBeside(`=SURVREG(A1:A5, B1:B5, C1:C5, "lognormal", "predict")`, data);
    medians.forEach((median, r) => near(Number(median), 2, SAME_MAXIMUM, `median ${r}`));
  });
});

describe("rounding in large covariate terms", () => {
  it("refuses durations on an exact line whose covariate terms cancel", () => {
    const covariates = "{0,0;300,301;600,600;900,901;1200,1200;1500,1501}";
    DISTRIBUTIONS.forEach((distribution) =>
      assert.equal(formulaValue(`=SURVREG({1;2;1;2;1;2}, {1;1;1;1;1;1}, ${covariates}, "${distribution}")`), "#NUM!", distribution),
    );
  });

  it("tests a slope whose coefficient and error are subnormal as it tests the same slope in units", () => {
    const durations = "{1;1.00000000000001;1.00000000000001;1.00000000000002}";
    const far = spilledBeside(`=SURVREG(${durations}, {1;1;1;1}, {-1.1e308;-1.1e308;1.1e308;1.1e308}, "lognormal")`, ALONE);
    const unit = spilledBeside(`=SURVREG(${durations}, {1;1;1;1}, {-1;-1;1;1}, "lognormal")`, ALONE);
    [3, 4].forEach((column) => near(numberAt(far, 1, column), numberAt(unit, 1, column), SAME_MAXIMUM, `column ${column}`));
  });

  it("predicts a far held-out covariate beside a tiny nonzero effect", () => {
    const data: StoredCellValue[][] = [
      [1, 1, -0.125],
      [1, 1, 0.125],
      [2, 1, 1e-307],
      [0.5, 1, -1e-307],
      ["", "", 5e307],
    ];
    const medians = spilledColumnBeside(`=SURVREG(A1:A5, B1:B5, C1:C5, "lognormal", "predict")`, data);
    near(Number(medians[4]) / 2 ** 320, 1, SAME_MAXIMUM, "held-out median");
  });
});

describe("sizes, error order and overflow", () => {
  const { rows, args } = sheetOf(SMALL.durations, SMALL.events, SMALL.covariates);

  it("answers #NUM! with fewer subjects than regression coefficients, before building the information", () => {
    assert.equal(formulaValue("=SURVREG(1, 1, SEQUENCE(1, 16384))"), "#NUM!");
    assert.equal(formulaValue("=SURVREG({1;2}, {1;1}, {1,2;3,5})"), "#NUM!");
  });

  it("answers the column lengths' #N/A before an error cell, as COXPH does", () => {
    const data: StoredCellValue[][] = [
      ["=1/0", 1, 0.5],
      [2, 1, 0.7],
    ];
    assert.equal(firstCell("=SURVREG(A1:A2, B1:B2, C1:C1)", data), "#N/A");
    assert.equal(firstCell("=SURVREG(A1:A2, B1:B2, C1:C2)", data), "#DIV/0!");
  });

  it("answers #NUM! for a predicted median past the largest number, and 0 for one below the smallest", () => {
    const slope = numberAt(spilledBeside(`=SURVREG(${args})`, rows), 1, 1);
    const FAR = 1e6;
    const extremes = [...rows, ["", "", Math.sign(slope) * FAR], ["", "", -Math.sign(slope) * FAR]];
    const predicted = spilledColumnBeside(`=SURVREG(A1:A14, B1:B14, C1:C14, , "predict")`, extremes);
    assert.deepEqual(predicted.slice(12), ["#NUM!", 0]);
  });
});

// A seed drawn from the clock, when none is given, is below this.
const SEED_RANGE = 1_000_000;
const baseSeed = Number(process.env["SURVREG_SEED"] ?? Date.now() % SEED_RANGE);
const TRIALS = 8;

/** A cohort drawn from a Weibull AFT model with one covariate, some subjects censored. */
function cohort(random: Random): { durations: number[]; events: number[]; covariates: number[][] } {
  const n = 15 + Math.floor(random() * 40);
  const covariates = Array.from({ length: n }, () => [Math.round((random() * 4 - 2) * 100) / 100]);
  const durations = covariates.map(([x = 0]) => Math.round(Math.exp(1 + 0.4 * x) * (-Math.log(random())) ** 0.7 * 1000) / 1000 + 0.001);
  const events = durations.map((_, r) => (r === 0 || random() < 0.8 ? 1 : 0));
  return { durations, events, covariates };
}

describe(`generated cohorts (seed ${baseSeed}; rerun with SURVREG_SEED=${baseSeed})`, () => {
  it("scaling every duration by k moves only the intercept, by log k, and the log-likelihood by −events·log k", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const distribution = pick(random, DISTRIBUTIONS);
      const data = cohort(random);
      const k = pick(random, [0.001, 0.5, 7, 1e4]);
      const fitted = (scale: number) => {
        const { rows, args } = sheetOf(
          data.durations.map((d) => d * scale),
          data.events,
          data.covariates,
        );
        return spilledBeside(`=SURVREG(${args}, "${distribution}")`, rows);
      };
      const [base, scaled] = [fitted(1), fitted(k)];
      const label = `${distribution} k=${k}`;
      near(numberAt(scaled, 1, 1), numberAt(base, 1, 1), SAME_MAXIMUM, `${label} slope`);
      near(numberAt(scaled, 2, 1), numberAt(base, 2, 1) + Math.log(k), SAME_MAXIMUM, `${label} intercept`);
      near(numberAt(scaled, 3, 1), numberAt(base, 3, 1), SAME_MAXIMUM, `${label} shape`);
      const events = data.events.reduce((sum, event) => sum + event, 0);
      near(numberAt(scaled, 4, 1), numberAt(base, 4, 1) - events * Math.log(k), SAME_MAXIMUM, `${label} log-likelihood`);
    });
  });

  it("shifting the covariate moves only the intercept, and the medians not at all", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const distribution = pick(random, DISTRIBUTIONS);
      const data = cohort(random);
      const shift = pick(random, [-50, 3, 1000, 1e6]);
      const run = (offset: number, part: string) => {
        const { rows, args } = sheetOf(
          data.durations,
          data.events,
          data.covariates.map(([x = 0]) => [x + offset]),
        );
        return spilledBeside(`=SURVREG(${args}, "${distribution}", "${part}")`, rows);
      };
      const [base, shifted] = [run(0, "summary"), run(shift, "summary")];
      const label = `${distribution} shift ${shift}`;
      near(numberAt(shifted, 1, 1), numberAt(base, 1, 1), SAME_MAXIMUM, `${label} slope`);
      const interceptGap = numberAt(shifted, 2, 1) - (numberAt(base, 2, 1) - shift * numberAt(base, 1, 1));
      assert.ok(Math.abs(interceptGap) <= SAME_MAXIMUM * Math.max(1, Math.abs(shift)), `${label} intercept: off by ${interceptGap}`);
      near(numberAt(shifted, 4, 1), numberAt(base, 4, 1), SAME_MAXIMUM, `${label} log-likelihood`);
      const [before, after] = [run(0, "predict"), run(shift, "predict")];
      before.forEach((_, r) => near(numberAt(after, r, 0), numberAt(before, r, 0), SAME_MAXIMUM, `${label} median ${r}`));
    });
  });
});
