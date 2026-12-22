// MVNORM.DIST and MVT.DIST with cumulative TRUE against the cases tests/tools/generate_multivariate_cdf_reference.py
// drew: one and two variables against mpmath's quadrature at EXACT_TOLERANCE, more against scipy's own Genz
// integrators at LATTICE_ACCURACY (the accuracy docs/functions.md states) plus the reference's recorded error estimate.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isNumberList, describeReference, pandasReference } from "./pandasReference.ts";
import { spilledBeside } from "./formulaAnswers.ts";

interface CdfCase {
  x: number[];
  mean: number[];
  cov: number[][];
  df: number;
  normal: number;
  student: number;
  referenceErrors: number[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumberList);
const isCase = (value: unknown): value is CdfCase =>
  isRecord(value) &&
  isNumberList(value["x"]) &&
  isNumberList(value["mean"]) &&
  isMatrix(value["cov"]) &&
  typeof value["df"] === "number" &&
  typeof value["normal"] === "number" &&
  typeof value["student"] === "number" &&
  isNumberList(value["referenceErrors"]);

const EXACT_TOLERANCE = 1e-12;
const LATTICE_ACCURACY = 1e-5;
const EXACT_UP_TO = 2;
const DRAWN_SIZES = 7;
const CASES_PER_SIZE = 12;
const STRONG_PAIRS = 5;
const GENERATED_CASES = DRAWN_SIZES * CASES_PER_SIZE + STRONG_PAIRS;
const REFERENCE_ERROR_CAP = 1e-6;
const LAWS = 2;

const arrayOf = (rows: readonly (readonly number[])[]): string => `{${rows.map((row) => row.join(",")).join(";")}}`;

/** The one value a formula spills, a number. */
function answerOf(formula: string): number {
  const rows = spilledBeside(formula, [[0]]);
  assert.equal(rows.length, 1, formula);
  const [[value] = []] = rows;
  assert.ok(typeof value === "number", `${formula}: ${String(value)}`);
  return value;
}

const reference = pandasReference("multivariate-cdf-reference.json", isCase);

/** Whether a case records one error per law, zero where mpmath answers, within the generator's cap otherwise. */
const recordsErrors = (each: CdfCase): boolean =>
  each.referenceErrors.length === LAWS &&
  each.referenceErrors.every((error) => (each.mean.length <= EXACT_UP_TO ? error === 0 : error >= 0 && error <= REFERENCE_ERROR_CAP));

describe("the multivariate CDF fixture", () => {
  it("keeps every case the generator draws, each with its recorded errors", () => {
    assert.equal(reference.cases.length, GENERATED_CASES);
    assert.ok(reference.cases.every(recordsErrors));
  });
});

describeReference(
  "MVNORM.DIST and MVT.DIST with cumulative TRUE against mpmath and scipy",
  reference,
  (each) => `${each.mean.length} variables, df ${each.df}`,
  (each) => {
    const args = `${arrayOf([each.x])},${arrayOf([each.mean])},${arrayOf(each.cov)}`;
    const exact = each.mean.length <= EXACT_UP_TO;
    const [normalError = 0, studentError = 0] = each.referenceErrors;
    const normal = answerOf(`=MVNORM.DIST(${args},TRUE)`);
    const student = answerOf(`=MVT.DIST(${args},${each.df},TRUE)`);
    assert.ok(Math.abs(normal - each.normal) <= (exact ? EXACT_TOLERANCE : LATTICE_ACCURACY + normalError), `normal ${normal} vs ${each.normal}`);
    assert.ok(Math.abs(student - each.student) <= (exact ? EXACT_TOLERANCE : LATTICE_ACCURACY + studentError), `t ${student} vs ${each.student}`);
  },
);
