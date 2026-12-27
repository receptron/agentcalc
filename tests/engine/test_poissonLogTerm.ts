// The Poisson family's log-likelihood at whole counts and at fractions below 1, against mpmath
// (tests/tools/generate_poisson_log_term_reference.py): one observation at a time, and POISSON.REG's and GLM's summary
// rows over tables of counts far below 1, where the saddle point's Stirling remainder once cancelled to 0.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { referenceCases } from "./referenceFixture.ts";
import { isClose } from "./summaryTable.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { familyOf } from "../../src/engine/functions/glm-families.ts";
import { countLogTerm } from "../../src/engine/functions/count-eta-terms-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

const FIXTURE = "poisson-log-term-reference.json";
// The log of the mean and the series of ln Γ(1 + y)/y each round once; the parts are not of opposite sign to any degree.
const LOG_TERM_TOLERANCE = 1e-13;
// A subnormal count's term is rounded to the subnormal grid as it is multiplied in.
const SUBNORMAL_STEPS = 2 * Number.MIN_VALUE;

interface LogTermCase {
  y: number;
  mean: number;
  logLikelihood: number;
}

interface FitCase {
  link: string;
  rows: number[][];
  logLikelihood: number;
  nullLogLikelihood: number;
  pseudoRSquared: number;
}

const isNumber = (value: unknown): value is number => typeof value === "number";
const field = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined);
const isLogTermCase = (value: unknown): value is LogTermCase => ["y", "mean", "logLikelihood"].every((key) => isNumber(field(value, key)));
const isRow = (row: unknown): row is number[] => Array.isArray(row) && row.every(isNumber);
const isFitCase = (value: unknown): value is FitCase => {
  const rows = field(value, "rows");
  return (
    typeof field(value, "link") === "string" &&
    Array.isArray(rows) &&
    rows.every(isRow) &&
    ["logLikelihood", "nullLogLikelihood", "pseudoRSquared"].every((key) => isNumber(field(value, key)))
  );
};

function fitCases(): FitCase[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${FIXTURE}`, import.meta.url), "utf8"));
  const fits = field(parsed, "fits");
  assert.ok(Array.isArray(fits) && fits.length > 0 && fits.every(isFitCase), `${FIXTURE} holds fits`);
  return fits.filter(isFitCase);
}

const summaryCell = (table: CellValue[][], label: string): CellValue | undefined => table.find((row) => row[0] === label)?.[1];

/** The pseudo R² is formed from llnull − llf, so the terms' share of error grows by how far that difference cancels. */
const pseudoTolerance = ({ logLikelihood, nullLogLikelihood }: FitCase): number =>
  (LOG_TERM_TOLERANCE * (Math.abs(logLikelihood) + Math.abs(nullLogLikelihood))) / Math.abs(nullLogLikelihood - logLikelihood);

function expectSummary(formula: string, reference: FitCase): void {
  const n = reference.rows.length;
  const table = spilledBeside(formula.replaceAll("{n}", String(n)), reference.rows);
  const label = `${formula} ${JSON.stringify(reference.rows)}`;
  assert.ok(isClose(summaryCell(table, "Log-Likelihood"), reference.logLikelihood, LOG_TERM_TOLERANCE, 0), label);
  assert.ok(isClose(summaryCell(table, "Pseudo R-squ. (CS)"), reference.pseudoRSquared, pseudoTolerance(reference), 0), label);
}

describe("the Poisson family's log-likelihood term", () => {
  const cases = referenceCases(FIXTURE, isLogTermCase);

  it("matches mpmath to a relative share, however small the count", () => {
    cases.forEach(({ y, mean, logLikelihood }) =>
      assert.ok(isClose(familyOf("poisson", 1).logLikelihood(y, mean, 1, 1), logLikelihood, LOG_TERM_TOLERANCE, SUBNORMAL_STEPS), `${y} ${mean}`),
    );
  });

  it("matches mpmath from the linear predictor, as the log link's summary reads it", () => {
    cases.forEach(({ y, mean, logLikelihood }) =>
      assert.ok(isClose(countLogTerm(y, mean, Math.log(mean)), logLikelihood, LOG_TERM_TOLERANCE, SUBNORMAL_STEPS), `${y} ${mean}`),
    );
  });
});

describe("a Poisson fit's summary over counts far below 1", () => {
  it("gives POISSON.REG mpmath's log-likelihood and pseudo R² under the log link", () => {
    fitCases()
      .filter(({ link }) => link === "log")
      .forEach((reference) => expectSummary("=POISSON.REG(A1:A{n},B1:B{n},TRUE)", reference));
  });

  it("gives GLM mpmath's log-likelihood and pseudo R² under either link", () => {
    fitCases().forEach((reference) => expectSummary(`=GLM(A1:A{n},B1:B{n},"poisson","${reference.link}",TRUE,FALSE,TRUE)`, reference));
  });
});
