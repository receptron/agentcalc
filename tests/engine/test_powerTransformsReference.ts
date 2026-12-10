// WINSORIZE, BOXCOX and YEOJOHNSON against scipy over the samples
// tests/tools/generate_power_transforms_reference.py drew: winsorize exactly; the transforms at fixed
// lambdas within 1e-12 relative; the log-likelihoods there within 1e-12 of scipy's or closer to the
// exact (mpmath) value; the maximum-likelihood lambda at least as close to the exact one as scipy's
// (scipy's Brent stops near 1.5e-8), so at least as likely, and its values as close to the exact ones.

import assert from "node:assert/strict";
import { boxcoxLogLikelihood, yeojohnsonLogLikelihood } from "../../src/engine/functions/power-transforms-math.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

type Cells = (number | string)[];

interface Fit {
  lambda: number;
  values: Cells;
  llf: number | null;
  exact_lambda?: number;
  exact_values?: number[];
}

interface FixedLambda {
  lambda: number;
  yeojohnson: Cells;
  yeojohnson_llf?: number | string;
  yeojohnson_exact_llf?: number;
  boxcox?: Cells;
  boxcox_llf?: number | string;
  boxcox_exact_llf?: number;
}

interface PowerCase {
  shape: string;
  values: number[];
  winsorize: { lower: number; upper: number; values: number[] }[];
  fixed: FixedLambda[];
  boxcox: Fit | string;
  yeojohnson: Fit | string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCells = (value: unknown): value is Cells => Array.isArray(value) && value.every((each) => typeof each === "number" || typeof each === "string");
const isOptional = (value: unknown, check: (each: unknown) => boolean): boolean => value === undefined || check(value);
const isNumberOrText = (value: unknown): boolean => typeof value === "number" || typeof value === "string";

const isFit = (value: unknown): value is Fit | string =>
  typeof value === "string" ||
  (isRecord(value) &&
    typeof value["lambda"] === "number" &&
    isCells(value["values"]) &&
    (value["llf"] === null || typeof value["llf"] === "number") &&
    isOptional(value["exact_lambda"], (each) => typeof each === "number") &&
    isOptional(value["exact_values"], isNumberList));

const isFixedLambda = (value: unknown): value is FixedLambda =>
  isRecord(value) &&
  typeof value["lambda"] === "number" &&
  isCells(value["yeojohnson"]) &&
  isOptional(value["yeojohnson_llf"], isNumberOrText) &&
  isOptional(value["yeojohnson_exact_llf"], (each) => typeof each === "number") &&
  isOptional(value["boxcox"], isCells) &&
  isOptional(value["boxcox_llf"], isNumberOrText) &&
  isOptional(value["boxcox_exact_llf"], (each) => typeof each === "number");

const isWinsorized = (value: unknown): boolean =>
  isRecord(value) && typeof value["lower"] === "number" && typeof value["upper"] === "number" && isNumberList(value["values"]);

const isPowerCase = (value: unknown): value is PowerCase =>
  isRecord(value) &&
  typeof value["shape"] === "string" &&
  isNumberList(value["values"]) &&
  Array.isArray(value["winsorize"]) &&
  value["winsorize"].every(isWinsorized) &&
  Array.isArray(value["fixed"]) &&
  value["fixed"].every(isFixedLambda) &&
  isFit(value["boxcox"]) &&
  isFit(value["yeojohnson"]);

const RELATIVE_TOLERANCE = 1e-12;
/** Where scipy's lambda is all but exact, the engine's may differ from the exact one by this much. */
const LAMBDA_SLACK = 1e-12;
/** Without an exact lambda (mpmath found no root near scipy's), the engine's is within this of scipy's. */
const LAMBDA_TOLERANCE = 1e-6;

const within = (actual: CellValue | undefined, expected: number | string, tolerance: number): boolean =>
  typeof expected === "number" && typeof actual === "number" ? Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), 1) : actual === expected;

/** What `formula` spills over the case's values down column A, as one list. */
const spilled = (formula: (range: string) => string, each: PowerCase): CellValue[] =>
  spilledBeside(
    formula(`A1:A${each.values.length}`),
    each.values.map((value) => [value]),
  ).flat();

function assertCells(actual: readonly CellValue[], expected: Cells | string, tolerance: number, label: string): void {
  const cells = typeof expected === "string" ? [expected] : expected;
  assert.equal(actual.length, cells.length, `${label}: ${JSON.stringify(actual)}`);
  cells.forEach((cell, at) => assert.ok(within(actual[at], cell, tolerance), `${label} ${at}: ${String(actual[at])} vs ${cell}`));
}

/** Within 1e-12 of scipy's, or at least as close as scipy's to the exact value. */
const llfAgrees = (ours: number, scipys: number | string | undefined, exact: number | undefined): boolean =>
  typeof scipys !== "number" || within(ours, scipys, RELATIVE_TOLERANCE) || (exact !== undefined && Math.abs(ours - exact) <= Math.abs(scipys - exact));

function assertFixedLambdas(each: PowerCase): void {
  each.fixed.forEach((row) => {
    assertCells(
      spilled((range) => `=YEOJOHNSON(${range},${row.lambda})`, each),
      row.yeojohnson,
      RELATIVE_TOLERANCE,
      `yeojohnson ${row.lambda}`,
    );
    if (row.boxcox)
      assertCells(
        spilled((range) => `=BOXCOX(${range},${row.lambda})`, each),
        row.boxcox,
        RELATIVE_TOLERANCE,
        `boxcox ${row.lambda}`,
      );
    assert.ok(llfAgrees(yeojohnsonLogLikelihood(each.values, row.lambda), row.yeojohnson_llf, row.yeojohnson_exact_llf), `yeojohnson_llf ${row.lambda}`);
    if (row.boxcox) assert.ok(llfAgrees(boxcoxLogLikelihood(each.values, row.lambda), row.boxcox_llf, row.boxcox_exact_llf), `boxcox_llf ${row.lambda}`);
  });
}

/** The engine's lambda at least as close to the exact one as scipy's, and each value as close to the exact values as scipy's. */
function assertCloserThanScipy(name: string, each: PowerCase, expected: Fit, lambda: number, exact: number, exactValues: readonly number[]): void {
  const slack = LAMBDA_SLACK * Math.max(1, Math.abs(exact));
  assert.ok(Math.abs(lambda - exact) <= Math.abs(expected.lambda - exact) + slack, `${name} lambda ${lambda} vs scipy ${expected.lambda}, exact ${exact}`);
  const values = spilled((range) => `=${name}(${range})`, each);
  exactValues.forEach((value, at) => {
    const [ours, scipys] = [values[at], expected.values[at]];
    const scipyMiss = typeof scipys === "number" ? Math.abs(scipys - value) : Number.POSITIVE_INFINITY;
    assert.ok(
      typeof ours === "number" && Math.abs(ours - value) <= scipyMiss + RELATIVE_TOLERANCE * Math.max(1, Math.abs(value)),
      `${name} value ${at}: ${String(ours)}, scipy ${String(scipys)}, exact ${value}`,
    );
  });
}

function assertFit(name: string, each: PowerCase, expected: Fit | string): void {
  const lambda = spilled((range) => `=${name}(${range},,"lambda")`, each)[0];
  if (typeof expected === "string") return assert.equal(lambda, expected, `${name} lambda`);
  assert.equal(typeof lambda, "number", `${name} lambda ${String(lambda)}`);
  if (typeof lambda !== "number") return;
  if (expected.exact_lambda !== undefined && expected.exact_values)
    return assertCloserThanScipy(name, each, expected, lambda, expected.exact_lambda, expected.exact_values);
  assert.ok(within(lambda, expected.lambda, LAMBDA_TOLERANCE), `${name} lambda ${lambda} vs ${expected.lambda}`);
}

describeReference(
  "WINSORIZE, BOXCOX and YEOJOHNSON against scipy",
  pandasReference("power-transforms-reference.json", isPowerCase),
  (each) => `${each.shape}, ${each.values.length} values`,
  (each) => {
    each.winsorize.forEach(({ lower, upper, values }) =>
      assert.deepEqual(
        spilled((range) => `=WINSORIZE(${range},${lower},${upper})`, each),
        values,
        `winsorize ${lower} ${upper}`,
      ),
    );
    assertFixedLambdas(each);
    assertFit("BOXCOX", each, each.boxcox);
    assertFit("YEOJOHNSON", each, each.yeojohnson);
  },
);
