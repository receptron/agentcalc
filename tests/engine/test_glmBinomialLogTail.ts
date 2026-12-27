// GLM's binomial fit under the log link with means near 1: the failure shares come from the counts and from η, so the
// coefficients, standard errors and summary rows match references worked at high precision
// (tests/tools/generate_glm_binomial_log_reference.py).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { countsCarryFailure, failureShares, tailedPearsonPart } from "../../src/engine/functions/glm-tail-math.ts";
import { mergedRows } from "../../src/engine/functions/glm-rows-math.ts";

interface ReferenceCase {
  name: string;
  successes: number[];
  trials: number[];
  xs: number[];
  coefficients: number[];
  standardErrors: number[];
  deviance: number;
  pearson: number;
  logLikelihood: number;
  pseudoR2: number;
}

type ConstantOnlyCase = Omit<ReferenceCase, "xs">;

const REFERENCE: { cases: ReferenceCase[]; constantOnly: ConstantOnlyCase[] } = JSON.parse(
  readFileSync(new URL("./fixtures/glm-binomial-log-reference.json", import.meta.url), "utf8"),
);
// Each answer rounds a few times past the reference's one rounding; main was off by up to about a hundredth.
const RELATIVE_TOLERANCE = 1e-13;
const COEFFICIENT_COLUMN = 1;
const ERROR_COLUMN = 2;
const SUMMARY_LABELS: [string, "logLikelihood" | "deviance" | "pearson" | "pseudoR2"][] = [
  ["Log-Likelihood", "logLikelihood"],
  ["Deviance", "deviance"],
  ["Pearson chi2", "pearson"],
  ["Pseudo R-squ. (CS)", "pseudoR2"],
];

// A fit that is not saturated takes q through rounded coefficients, a few ulps of q off residuals hundreds of them
// wide; its summary is stationary at the fit, so it moves by about the square of that share.
const STATIONARY_TOLERANCE = 1e-4;
const SUMMARY_TOLERANCES: Record<string, number> = { halfwayLine: STATIONARY_TOLERANCE };

const assertNear = (value: unknown, reference: number, label: string, tolerance = RELATIVE_TOLERANCE, floor = 0): void =>
  assert.ok(
    typeof value === "number" && Math.abs(value - reference) <= Math.max(tolerance * Math.abs(reference), floor),
    `${label}: ${String(value)} vs ${reference}`,
  );

// A slope of 0 is solved beside the constant, so it is known only to the constant's last digit.
const coefficientFloor = (coefficients: readonly number[]): number => Number.EPSILON * Math.max(...coefficients.map(Math.abs));

const tableOf = ({ successes, trials, xs }: ReferenceCase): unknown[][] => {
  const n = xs.length;
  const rows = xs.map((x, row) => [successes[row] ?? 0, x, trials[row] ?? 0]);
  return spilledBeside(`=GLM(A1:A${n},B1:B${n},"binomial","log",TRUE,,,C1:C${n})`, rows);
};

describe("GLM's binomial log-link fit with means near 1, against high-precision references", () => {
  REFERENCE.cases.forEach((reference) => {
    const table = tableOf(reference);
    it(`${reference.name}: coefficients and standard errors`, () => {
      reference.coefficients.forEach((value, j) =>
        assertNear(table[j + 1]?.[COEFFICIENT_COLUMN], value, `coefficient ${j}`, RELATIVE_TOLERANCE, coefficientFloor(reference.coefficients)),
      );
      reference.standardErrors.forEach((value, j) => assertNear(table[j + 1]?.[ERROR_COLUMN], value, `standard error ${j}`));
    });
    it(`${reference.name}: log-likelihood, deviance, Pearson χ² and pseudo R²`, () => {
      const tolerance = SUMMARY_TOLERANCES[reference.name] ?? RELATIVE_TOLERANCE;
      SUMMARY_LABELS.forEach(([label, key]) => assertNear(table.find((row) => row[0] === label)?.[1], Number(reference[key]), label, tolerance));
    });
  });
});

describe("GLM's constant-only binomial log-link fit whose mean falls between two doubles", () => {
  REFERENCE.constantOnly.forEach((reference) => {
    it(`${reference.name}: the summary at the exact mean, the null model's`, () => {
      const rows = reference.successes.map((count, row) => [count, 1, reference.trials[row] ?? 0]);
      const n = rows.length;
      const table = spilledBeside(`=GLM(A1:A${n},B1:B${n},"binomial","log",FALSE,,,C1:C${n})`, rows);
      assertNear(table[1]?.[COEFFICIENT_COLUMN], reference.coefficients[0] ?? Number.NaN, "coefficient");
      SUMMARY_LABELS.forEach(([label, key]) => assertNear(table.find((row) => row[0] === label)?.[1], Number(reference[key]), label));
    });
  });
});

// Codex's rows: three identical rows of 2^125 trials, a failure share of 2^-20; a perfect constant-only fit.
const PERFECT_TRIALS = 2 ** 125;
const PERFECT_ROWS = [0, 1, 2].map(() => [PERFECT_TRIALS - 2 ** 105, 1, PERFECT_TRIALS]);
// Main's log-likelihood there: the saddle-point term of each row at its own share.
const PERFECT_LOG_LIKELIHOOD = -111.92749510729325;

describe("GLM's constant-only binomial log-link fit with a tiny failure share", () => {
  it("reports the perfect fit: no deviance, Pearson χ² or pseudo R², and main's log-likelihood", () => {
    const table = spilledBeside('=GLM(A1:A3,B1:B3,"binomial","log",FALSE,,,C1:C3)', PERFECT_ROWS);
    const value = (label: string): unknown => table.find((row) => row[0] === label)?.[1];
    assert.equal(value("Deviance"), 0);
    assert.equal(value("Pearson chi2"), 0);
    // −expm1(0) is −0, as on main.
    assert.ok(value("Pseudo R-squ. (CS)") === 0);
    assertNear(value("Log-Likelihood"), PERFECT_LOG_LIKELIHOOD, "Log-Likelihood");
  });
});

// Rows (successes, x, trials) whose fit is perfect: every fitted share is exactly its row's own.
const ONE_SHARE = PERFECT_TRIALS - 2 ** 105;
// Codex's rows: a group at 3/4 beside one at 1 − 2^-10 (main's log-likelihood).
const NEAR_ONE_SHARE = PERFECT_TRIALS - 2 ** 115;
const CANCELLING_LOG_LIKELIHOOD = -168.35612399398607;
const PERFECT_FITS: { name: string; formula: string; rows: number[][]; logLikelihood: number }[] = [
  {
    name: "a constant and a slope of 0",
    formula: '=GLM(A1:A3,B1:B3,"binomial","log",TRUE,,,C1:C3)',
    rows: [0, 1, 2].map((x) => [ONE_SHARE, x, PERFECT_TRIALS]),
    logLikelihood: PERFECT_LOG_LIKELIHOOD,
  },
  {
    name: "two groups, each fitted exactly",
    formula: '=GLM(A1:A4,B1:B4,"binomial","log",TRUE,,,C1:C4)',
    rows: [0, 0, 1, 1].map((x) => [PERFECT_TRIALS - 2 ** (105 + x), x, PERFECT_TRIALS]),
    logLikelihood: -149.92980636994193,
  },
  {
    name: "two groups fitted exactly, the slope cancelling most of the constant at x = 1",
    formula: '=GLM(A1:A4,B1:B4,"binomial","log",TRUE,,,C1:C4)',
    rows: [0, 0, 1, 1].map((x) => [x === 0 ? 0.75 * PERFECT_TRIALS : NEAR_ONE_SHARE, x, PERFECT_TRIALS]),
    logLikelihood: CANCELLING_LOG_LIKELIHOOD,
  },
  {
    name: "a share of 0.8 whose weighted mean rounds up",
    formula: '=GLM(A1:A3,B1:B3,"binomial","log",FALSE,,,C1:C3)',
    rows: [0, 1, 2].map(() => [0.8 * PERFECT_TRIALS, 1, PERFECT_TRIALS]),
    logLikelihood: -129.97303975898132,
  },
  {
    name: "trials whose total passes the doubles",
    formula: '=GLM(A1:A3,B1:B3,"binomial","log",FALSE,,,C1:C3)',
    rows: [0, 1, 2].map(() => [5e307, 1, 1e308]),
    logLikelihood: -1064.4716870211832,
  },
];

// Codex's round-3 rows, whose shares are all doubles (successes, x, trials): main's summary, bit for bit.
const NEAR_PERFECT: { name: string; rows: number[][]; deviance: number; pearson: number }[] = [
  {
    name: "two shares either side of a half",
    rows: [-1, 1].map((sign) => [PERFECT_TRIALS / 2 + sign * 2 ** 72, 1, PERFECT_TRIALS]),
    deviance: 4194304,
    pearson: 4194304,
  },
  {
    name: "a perfect fit at 13/17, whose 1 − y misses f by ulps",
    rows: [0, 1].map(() => [13 * PERFECT_TRIALS, 1, 17 * PERFECT_TRIALS]),
    deviance: 0,
    pearson: 0,
  },
  {
    name: "a near-perfect constant fit",
    rows: [-1, 1].map((sign) => [ONE_SHARE + sign * 2 ** 72, 1, PERFECT_TRIALS]),
    deviance: 1099512676353,
    pearson: 1099512676353,
  },
];

describe("GLM's binomial log-link fit near perfect, where every share is a double: main's summary", () => {
  NEAR_PERFECT.forEach(({ name, rows, deviance, pearson }) => {
    it(name, () => {
      const table = spilledBeside('=GLM(A1:A2,B1:B2,"binomial","log",FALSE,,,C1:C2)', rows);
      const value = (label: string): unknown => table.find((row) => row[0] === label)?.[1];
      assert.equal(value("Deviance"), deviance);
      assert.equal(value("Pearson chi2"), pearson);
      assert.ok(value("Pseudo R-squ. (CS)") === 0);
    });
  });
});

// Codex's round-4 rows: an all-success row beside rows with failures, near μ = 1 (successes, x, trials).
const ALL_SUCCESS_TRIALS = 4.2e15;
const allSuccessRows = [0, 2, 3].map((failures) => [ALL_SUCCESS_TRIALS - failures, 1, ALL_SUCCESS_TRIALS]);
// mpmath at 100 digits, q = 5/(3T): an all-success row's failure share stays its exact 0 beside q.
const ALL_SUCCESS = { logLikelihood: -4.930779, deviance: 4.256006, pearson: 2.8 };
const ALL_SUCCESS_TOLERANCE = 1e-6;
const SHARED_SCALE = 2 ** 120;

describe("GLM's binomial log-link fit with an all-success row", () => {
  it("takes q beside its exact 0 where 1 − μ loses q", () => {
    const table = spilledBeside('=GLM(A1:A3,B1:B3,"binomial","log",FALSE,,,C1:C3)', allSuccessRows);
    const value = (label: string): number => Number(table.find((row) => row[0] === label)?.[1]);
    assert.ok(Math.abs(value("Log-Likelihood") - ALL_SUCCESS.logLikelihood) < ALL_SUCCESS_TOLERANCE);
    assert.ok(Math.abs(value("Deviance") - ALL_SUCCESS.deviance) < ALL_SUCCESS_TOLERANCE);
    assert.ok(Math.abs(value("Pearson chi2") - ALL_SUCCESS.pearson) < ALL_SUCCESS_TOLERANCE);
    assert.ok(Math.abs(value("Pseudo R-squ. (CS)")) < ALL_SUCCESS_TOLERANCE);
  });
});

describe("GLM's binomial log-link constant-only fit whose rows share their shares", () => {
  it("is main's fit bit for bit where no row's counts carry digits 1 − y lost", () => {
    const table = spilledBeside(
      '=GLM(A1:A2,B1:B2,"binomial","log",FALSE,,,C1:C2)',
      [0, 1].map(() => [4 * SHARED_SCALE, 1, 6 * SHARED_SCALE]),
    );
    const value = (label: string): unknown => table.find((row) => row[0] === label)?.[1];
    assert.equal(table[1]?.[1], -0.4054651081081644);
    assert.equal(table[1]?.[2], 1.770494733737654e-19);
    assert.equal(value("Log-Likelihood"), -85.30322080605457);
    assert.ok(value("Deviance") === 0 && value("Pearson chi2") === 0);
  });

  it("takes the shared pair in its summary where the counts carry them", () => {
    const rows = [0, 1].map(() => [(1e15 - 3) * SHARED_SCALE, 3, 1e15 * SHARED_SCALE]);
    const table = spilledBeside('=GLM(A1:A2,B1:B2,"binomial","log",FALSE,,,C1:C2)', rows);
    const value = (label: string): unknown => table.find((row) => row[0] === label)?.[1];
    assertNear(value("Log-Likelihood"), -86.11415102227089, "Log-Likelihood");
    assert.ok(value("Deviance") === 0 && value("Pearson chi2") === 0 && value("Pseudo R-squ. (CS)") === 0);
  });
});

describe("GLM's binomial log-link fit where it is perfect: main's summary, each row's shares its own", () => {
  PERFECT_FITS.forEach(({ name, formula, rows, logLikelihood }) => {
    it(name, () => {
      const table = spilledBeside(formula, rows);
      const value = (label: string): unknown => table.find((row) => row[0] === label)?.[1];
      assert.equal(value("Deviance"), 0, JSON.stringify(table[0]));
      assert.equal(value("Pearson chi2"), 0);
      assertNear(value("Log-Likelihood"), logLikelihood, "Log-Likelihood");
      if (!formula.includes("TRUE")) assert.ok(value("Pseudo R-squ. (CS)") === 0, String(value("Pseudo R-squ. (CS)")));
    });
  });
});

// Codex's rows: shares in geometric progression (1482² = 1521 · 1444) on 1600 · 2^110 trials, fitted exactly by a
// constant and a slope, though more groups than coefficients leave the maximum to the fit.
const GEOMETRIC_SCALE = 2 ** 110;
const GEOMETRIC_ROWS = [1521, 1482, 1444].map((count, x) => [count * GEOMETRIC_SCALE, x, 1600 * GEOMETRIC_SCALE]);

describe("GLM's binomial log-link fit through every share, outside the counts' known maxima", () => {
  it("keeps main's zero deviance and Pearson χ², q's distance from f being the coefficients' error", () => {
    const table = spilledBeside('=GLM(A1:A3,B1:B3,"binomial","log",TRUE,,,C1:C3)', GEOMETRIC_ROWS);
    const value = (label: string): unknown => table.find((row) => row[0] === label)?.[1];
    assert.equal(value("Deviance"), 0);
    assert.equal(value("Pearson chi2"), 0);
  });
});

describe("mergedRows with failure shares", () => {
  it("keeps a group apart where its outcomes merge but its failure shares do not, the two staying paired", () => {
    const outcomesAlone = mergedRows([0, 1], [2 ** 30, 0.75], [[1, 1]]);
    assert.deepEqual(outcomesAlone.counts, [2]);
    const both = mergedRows([0, 1], [2 ** 30, 0.75], [[1, 1]], [1, 0]);
    assert.deepEqual(both, { failures: [1, 0], ys: [0, 1], weights: [2 ** 30, 0.75], design: [[1, 1]], counts: [1, 1] });
  });
});

describe("countsCarryFailure", () => {
  it("holds only where the counts' failure share differs from 1 − y", () => {
    assert.equal(countsCarryFailure({ ys: [(1e15 - 1) / 1e15], failures: [1e-15] }, 0), true);
    assert.equal(countsCarryFailure({ ys: [1 - 2 ** -20], failures: [2 ** -20] }, 0), false);
    assert.equal(countsCarryFailure({ ys: [0.25] }, 0), false);
    // 13/17 of 2^125 trials: f and 1 − y differ by a few ulps only.
    assert.equal(countsCarryFailure({ ys: [13 / 17], failures: [4 / 17] }, 0), false);
  });
});

describe("failureShares", () => {
  it("takes T − s over T at or above half the trials, where T − s is exact", () => {
    const trials = 1e15;
    assert.deepEqual(failureShares([trials - 1, trials / 2, trials], [trials, trials, trials]), [1 / trials, 1 / 2, 0]);
    assert.notEqual(1 - (trials - 1) / trials, 1 / trials);
  });

  it("takes 1 − s/T below half, and handles fractional trials", () => {
    assert.deepEqual(failureShares([0, 1, 1.5], [4, 4, 2.5]), [1, 1 - 1 / 4, 1 / 2.5]);
  });

  it("gives an empty list for no rows", () => {
    assert.deepEqual(failureShares([], []), []);
  });
});

describe("tailedPearsonPart", () => {
  it("takes the residual from the failure shares above a half", () => {
    assert.equal(tailedPearsonPart(1 - 1e-15, 1 - 2e-15, { observed: 1e-15, fitted: 2e-15 }), 1e-15 ** 2 / ((1 - 2e-15) * 2e-15));
  });

  it("takes the residual from the outcome at or below a half", () => {
    assert.equal(tailedPearsonPart(0.25, 0.5, { observed: 0.75, fitted: 0.5 }), 0.0625 / 0.25);
  });
});
