// TREATMENT.EFFECT and PROPENSITY against the samples tests/tools/generate_treatment_effect_reference.py drew and
// asked statsmodels' TreatmentEffect about. Estimates agree as closeToPandas allows (a relative 1e-9, an absolute 1e-9
// near 0); statsmodels differentiates its moments numerically, so the standard errors and what is built from them agree
// to STATSMODELS_TOLERANCE.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { assertTableAgrees, closeToPandas, describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

type Cell = number | string;

interface TreatmentCase {
  ys: number[];
  ts: number[];
  xs: number[][];
  propensity: number[];
  answers: Record<string, Cell[][]>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCell = (cell: unknown): cell is Cell => typeof cell === "number" || typeof cell === "string";
const isRows = (value: unknown): value is Cell[][] => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isCell));

const isTreatmentCase = (value: unknown): value is TreatmentCase =>
  isRecord(value) &&
  isNumberList(value["ys"]) &&
  isNumberList(value["ts"]) &&
  Array.isArray(value["xs"]) &&
  value["xs"].every(isNumberList) &&
  isNumberList(value["propensity"]) &&
  isRecord(value["answers"]) &&
  Object.values(value["answers"]).every(isRows);

const reference = pandasReference("treatment-effect-reference.json", isTreatmentCase);

// statsmodels' finite-difference Jacobian (step 1e-4) moves its standard errors by about this share.
const STATSMODELS_TOLERANCE = 1e-6;
const HEADER = ["", "coef", "std err", "z", "P>|z|", "[0.025", "0.975]"];
const [COEFFICIENT_COLUMN, ERROR_COLUMN, Z_COLUMN, P_COLUMN, LOW_COLUMN] = [1, 2, 3, 4, 5];
const FIRST_COVARIATE = 2;
const COMBINATIONS = ["ipw/ate", "ipw/att", "ipw/atc", "ra/ate", "ra/att", "ra/atc", "aipw/ate", "ipwra/ate", "ipwra/att", "ipwra/atc"];

const sheetOf = (each: TreatmentCase): StoredCellValue[][] => each.ys.map((y, at) => [y, each.ts[at] ?? "", ...(each.xs[at] ?? [])]);
const columnLetter = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);

const covariatesOf = (each: TreatmentCase): string => `C1:${columnLetter(FIRST_COVARIATE + (each.xs[0]?.length ?? 0) - 1)}${each.ys.length}`;

function formulaOf(each: TreatmentCase, combination: string): string {
  const [method, part] = combination.split("/");
  const n = each.ys.length;
  return `=TREATMENT.EFFECT(A1:A${n},B1:B${n},${covariatesOf(each)},"${method}","${part}")`;
}

/** How far a cell may be from statsmodels': a share of it, of it and the standard error for an interval's end (which
 *  can lie near 0), and of z² times it for a two-sided normal p. */
function allowanceAt(column: number, row: readonly Cell[]): number {
  const [z, error, expected] = [row[Z_COLUMN], row[ERROR_COLUMN], row[column]];
  if (typeof expected !== "number" || typeof z !== "number" || typeof error !== "number") return 0;
  if (column === P_COLUMN) return STATSMODELS_TOLERANCE * Math.max(1, z * z) * expected;
  return STATSMODELS_TOLERANCE * (Math.abs(expected) + (column >= LOW_COLUMN ? error : 0));
}

/** A coefficient as closeToPandas allows; a cell statsmodels' covariance builds within its allowance. */
function agrees(actual: CellValue | undefined, expected: Cell, allowance: number | null): boolean {
  if (typeof expected !== "number") return actual === expected;
  if (typeof actual !== "number") return false;
  return allowance === null ? closeToPandas(actual, expected) : Math.abs(actual - expected) <= allowance;
}

function assertAnswer(each: TreatmentCase, combination: string, rows: Cell[][]): void {
  const answer = spilledBeside(formulaOf(each, combination), sheetOf(each));
  assert.ok(rows.length === ESTIMATE_ROWS && rows.every((row) => row.length === HEADER.length), `${combination}: fixture rows`);
  const expected: Cell[][] = [HEADER, ...rows, ["No. Observations", each.ys.length, "", "", "", "", ""]];
  assert.equal(answer.length, expected.length, `${combination}: ${JSON.stringify(answer)}`);
  expected.forEach((row, r) =>
    row.forEach((cell, c) => {
      const allowance = c === COEFFICIENT_COLUMN || r === 0 ? null : allowanceAt(c, row);
      assert.ok(agrees(answer[r]?.[c], cell, allowance), `${combination} row ${r} column ${c}: ${String(answer[r]?.[c])} vs ${String(cell)}`);
    }),
  );
}

// statsmodels clips IPWRA's propensities to [0.001, 0.999] in its moments only; a case past them checks that nothing is.
const IPWRA_BOUNDS = [0.001, 0.999];
// The width statsmodels' own IPWRA moments are written for; others go through the generator's patched slice.
const FIVE_COVARIATES = 5;
// The effect, POM0 and POM1.
const ESTIMATE_ROWS = 3;

it("has reference cases of one covariate, where statsmodels' RA and IPWRA S is singular, and of five", () => {
  const widths = new Set(reference.cases.map((each) => each.xs[0]?.length));
  assert.ok(widths.has(1) && widths.has(FIVE_COVARIATES), JSON.stringify([...widths]));
});

it("has a reference case whose propensities pass IPWRA's clipping bounds", () => {
  assert.ok(reference.cases.some((each) => each.propensity.some((p) => p < (IPWRA_BOUNDS[0] ?? 0) || p > (IPWRA_BOUNDS[1] ?? 1))));
});

describeReference(
  "TREATMENT.EFFECT against statsmodels' TreatmentEffect",
  reference,
  (each) => `${each.ys.length} rows, ${each.xs[0]?.length ?? 0} covariates`,
  (each) => {
    assert.deepEqual(Object.keys(each.answers).sort(), [...COMBINATIONS].sort());
    Object.entries(each.answers).forEach(([combination, rows]) => assertAnswer(each, combination, rows));
  },
);

describeReference(
  "PROPENSITY against statsmodels' Logit",
  reference,
  (each) => `${each.ys.length} rows`,
  (each) => {
    const answer = spilledColumnBeside(`=PROPENSITY(B1:B${each.ys.length},${covariatesOf(each)})`, sheetOf(each));
    assertTableAgrees([answer], [each.propensity], (actual, expected) => typeof actual === "number" && closeToPandas(actual, expected));
  },
);
