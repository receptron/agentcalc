// DIST and DIST.FIT against scipy 1.18.1 itself, over the parameters and samples
// tests/tools/generate_scipy_families_reference.py draws from a fixed seed (see that script for what each
// field is and how to regenerate it).
//
// Tolerances, each the widest the comparison needs:
// - values and the closed-form or root-solved fits: a few ulps, scipy's libm and numpy's pairwise sums aside;
// - logistic: scipy's optimize.root stops at its xtol, so the parameters are compared to that tolerance;
// - cauchy: scipy's Nelder-Mead stops near the maximum, so the parameters are compared loosely, and the
//   log-likelihood must be at least scipy's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  calledParameters,
  distributionValue,
  FIT_FAMILIES,
  type DistributionKind,
  type FitFamily,
} from "../../src/engine/functions/distribution-fit-families.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";

const VALUE = 1e-12;
const CLOSED_FORM = 1e-12;
/** scipy's optimize.root (hybr) stops within its xtol of the logistic's score root. */
const SCIPY_ROOT = 1e-7;
/** scipy's Nelder-Mead stops this near the Cauchy's maximum, measured in the scale. */
const SCIPY_SIMPLEX = 1e-2;

interface ValueCase {
  dist: FitFamily;
  params: number[];
  x: number[];
  q: number[];
  pdf: (number | null)[];
  cdf: (number | null)[];
  sf: (number | null)[];
  ppf: (number | null)[];
}
interface FitCase {
  dist: FitFamily;
  data: number[];
  loc: number | null;
  params: number[];
  loglik: number;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
const isAnswers = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((each) => each === null || typeof each === "number");
const isFamily = (value: unknown): value is FitFamily => FIT_FAMILIES.some((family) => family === value);
const KINDS: readonly DistributionKind[] = ["pdf", "cdf", "sf", "ppf"];
const isValueCase = (value: unknown): value is ValueCase =>
  isObject(value) &&
  isFamily(Reflect.get(value, "dist")) &&
  ["params", "x", "q"].every((key) => isNumbers(Reflect.get(value, key))) &&
  KINDS.every((kind) => isAnswers(Reflect.get(value, kind)));
const isFitCase = (value: unknown): value is FitCase =>
  isObject(value) &&
  isFamily(Reflect.get(value, "dist")) &&
  isNumbers(Reflect.get(value, "data")) &&
  isNumbers(Reflect.get(value, "params")) &&
  typeof Reflect.get(value, "loglik") === "number";

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/scipy-families-reference.json", import.meta.url), "utf8"));
const values: unknown = isObject(fixture) ? Reflect.get(fixture, "values") : undefined;
const fits: unknown = isObject(fixture) ? Reflect.get(fixture, "fits") : undefined;
assert.ok(Array.isArray(values) && values.length > 0 && values.every(isValueCase));
assert.ok(Array.isArray(fits) && fits.length > 0 && fits.every(isFitCase));
const VALUES = values.filter(isValueCase);
const FITS = fits.filter(isFitCase);

/** Within `tolerance` of scipy's value, or #NUM! (a non-finite number before the cell) where scipy's is inf or nan. */
function agrees(actual: CellValue | number, expected: number | null, tolerance: number): boolean {
  if (expected === null) return actual === NUM_ERROR || (typeof actual === "number" && !Number.isFinite(actual));
  return typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + Number.MIN_VALUE;
}

const inputsOf = (valueCase: ValueCase, kind: DistributionKind): number[] => (kind === "ppf" ? valueCase.q : valueCase.x);

describe(`DIST against scipy (${VALUES.length} parameter tuples over ${FIT_FAMILIES.length} families)`, () => {
  KINDS.forEach((kind) =>
    it(`answers ${kind} to a few ulps, outside the support and at the ends too`, () => {
      VALUES.forEach((valueCase) => {
        const parameters = calledParameters(valueCase.dist, valueCase.params);
        assert.ok(parameters !== null);
        inputsOf(valueCase, kind).forEach((x, at) => {
          const actual = distributionValue(kind, valueCase.dist, parameters, x);
          assert.ok(
            agrees(actual, valueCase[kind][at] ?? null, VALUE),
            `${valueCase.dist} ${kind}(${x}; ${valueCase.params.join(", ")}): ${actual} vs ${valueCase[kind][at]}`,
          );
        });
      });
    }),
  );

  it("answers the same in a sheet, each kind at one point of each tuple held in cells", () => {
    VALUES.forEach((valueCase) =>
      KINDS.forEach((kind) => {
        const x = inputsOf(valueCase, kind)[valueCase.params.length] ?? 0;
        const rows = [[x], ...valueCase.params.map((parameter) => [parameter])];
        const actual = valueBelow(rows, `=DIST("${valueCase.dist}", A1, A2:A${rows.length}, "${kind}")`);
        const expected = valueCase[kind][valueCase.params.length] ?? null;
        assert.ok(agrees(actual, expected, VALUE), `${valueCase.dist} ${kind}: ${String(actual)} vs ${expected}`);
      }),
    );
  });
});

/** DIST.FIT's spill beside the sample, loc written in where scipy was given floc. */
function fitTable({ data, dist, loc }: FitCase): CellValue[][] {
  return spilledBeside(
    `=DIST.FIT(A1:A${data.length}, "${dist}"${loc === null ? "" : `, ${loc}`})`,
    data.map((value) => [value]),
  );
}

const label = (fit: FitCase): string => `${fit.dist} n=${fit.data.length} loc=${String(fit.loc)}`;

/** The fitted parameters within `tolerance` of scipy's, measured in scipy's scale. */
function assertParameters(table: CellValue[][], fit: FitCase, tolerance: number): void {
  const scale = fit.params.at(-1) ?? 1;
  fit.params.forEach((expected, at) => {
    const actual = table[at]?.[1];
    assert.ok(
      typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(scale, Math.abs(expected)),
      `${label(fit)} param ${at}: ${String(actual)} vs ${expected}`,
    );
  });
}

const loglikOf = (table: CellValue[][], fit: FitCase): CellValue | undefined => table[fit.params.length]?.[1];

describe(`DIST.FIT against scipy (${FITS.length} samples)`, () => {
  it("fits laplace, uniform, rayleigh and gumbel to a few ulps, as scipy's closed forms and root", () => {
    FITS.filter((fit) => ["laplace", "uniform", "rayleigh", "gumbel_r", "gumbel_l"].includes(fit.dist)).forEach((fit) => {
      const table = fitTable(fit);
      assertParameters(table, fit, CLOSED_FORM);
      assert.ok(agrees(loglikOf(table, fit) ?? NUM_ERROR, fit.loglik, CLOSED_FORM), label(fit));
    });
  });

  it("fits logistic at the root of its scores, where scipy's solver stops near", () => {
    FITS.filter((fit) => fit.dist === "logistic").forEach((fit) => {
      const table = fitTable(fit);
      assertParameters(table, fit, SCIPY_ROOT);
      assert.ok(agrees(loglikOf(table, fit) ?? NUM_ERROR, fit.loglik, CLOSED_FORM), label(fit));
    });
  });

  it("fits cauchy at the maximum scipy's simplex stops near, never below its likelihood", () => {
    FITS.filter((fit) => fit.dist === "cauchy").forEach((fit) => {
      const table = fitTable(fit);
      assertParameters(table, fit, SCIPY_SIMPLEX);
      const loglik = loglikOf(table, fit);
      assert.ok(
        typeof loglik === "number" && !isSpreadsheetErrorValue(loglik) && loglik >= fit.loglik - CLOSED_FORM * Math.abs(fit.loglik),
        `${label(fit)}: ${String(loglik)}`,
      );
    });
  });
});
