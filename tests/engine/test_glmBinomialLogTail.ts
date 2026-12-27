// GLM's binomial fit under the log link with means near 1: the failure shares come from the counts and from η, so the
// coefficients, standard errors and summary rows match references worked at high precision
// (tests/tools/generate_glm_binomial_log_reference.py).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { failureShares, tailedPearsonPart } from "../../src/engine/functions/glm-tail-math.ts";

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

const REFERENCE: { cases: ReferenceCase[] } = JSON.parse(readFileSync(new URL("./fixtures/glm-binomial-log-reference.json", import.meta.url), "utf8"));
// Each answer rounds a few times past the reference's one rounding; main was off by up to about a hundredth.
const RELATIVE_TOLERANCE = 1e-13;
const COEFFICIENT_COLUMN = 1;
const ERROR_COLUMN = 2;
const SUMMARY_LABELS: [string, keyof ReferenceCase][] = [
  ["Log-Likelihood", "logLikelihood"],
  ["Deviance", "deviance"],
  ["Pearson chi2", "pearson"],
  ["Pseudo R-squ. (CS)", "pseudoR2"],
];

const assertNear = (value: unknown, reference: number, label: string): void =>
  assert.ok(typeof value === "number" && Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference), `${label}: ${String(value)} vs ${reference}`);

const tableOf = ({ successes, trials, xs }: ReferenceCase): unknown[][] => {
  const n = xs.length;
  const rows = xs.map((x, row) => [successes[row] ?? 0, x, trials[row] ?? 0]);
  return spilledBeside(`=GLM(A1:A${n},B1:B${n},"binomial","log",TRUE,,,C1:C${n})`, rows);
};

describe("GLM's binomial log-link fit with means near 1, against high-precision references", () => {
  REFERENCE.cases.forEach((reference) => {
    const table = tableOf(reference);
    it(`${reference.name}: coefficients and standard errors`, () => {
      reference.coefficients.forEach((value, j) => assertNear(table[j + 1]?.[COEFFICIENT_COLUMN], value, `coefficient ${j}`));
      reference.standardErrors.forEach((value, j) => assertNear(table[j + 1]?.[ERROR_COLUMN], value, `standard error ${j}`));
    });
    it(`${reference.name}: log-likelihood, deviance, Pearson χ² and pseudo R²`, () => {
      SUMMARY_LABELS.forEach(([label, key]) => assertNear(table.find((row) => row[0] === label)?.[1], Number(reference[key]), label));
    });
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
