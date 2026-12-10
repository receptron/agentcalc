// DIST.FIT and KS.1SAMP against scipy 1.18.1 itself, over the samples tests/tools/generate_dist_fit_reference.py
// draws from a fixed seed (see that script for what each field is and how to regenerate it).
//
// Tolerances, each the widest the comparison needs and no wider:
// - closed forms (norm, lognorm, expon): a few ulps, scipy's libm and numpy's pairwise sums aside;
// - gamma: scipy's brentq stops at its xtol, so the shape is compared to a looser relative tolerance;
// - Weibull: scipy's optimizer stops near the maximum, so the engine is compared to the root of the score
//   the script finds, and its log-likelihood must be at least scipy's;
// - kstwo: scipy adds Smirnov's series in double-double, the engine in doubles.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kolmogorovTail } from "../../src/engine/functions/ks-one-sample-math.ts";
import { smirnov } from "../../src/engine/functions/ks-smirnov-math.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const CLOSED_FORM = 1e-13;
const GAMMA_SHAPE = 1e-11;
const KS_STATISTIC = 1e-13;
const KS_PVALUE = 1e-11;
const KSTWO = 1e-10;
/** Against the engine's own fit, whose gamma shape sits a little apart from scipy's brentq stop. */
const [KS_FITTED_STATISTIC, KS_FITTED_PVALUE] = [1e-12, 1e-10];
/** scipy's Weibull optimizer stops within this share of the root. */
const SCIPY_OPTIMIZER = 1e-4;

interface Fitted {
  params: number[];
  loglik: number;
  aic: number;
  ks: [number, number];
}
interface FitCase extends Fitted {
  dist: string;
  data: number[];
  loc: number | null;
  root?: Fitted;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
const isFitted = (value: unknown): value is Fitted =>
  isObject(value) && isNumbers(Reflect.get(value, "params")) && typeof Reflect.get(value, "loglik") === "number" && isNumbers(Reflect.get(value, "ks"));
const isFitCase = (value: unknown): value is FitCase =>
  isFitted(value) &&
  typeof Reflect.get(value, "dist") === "string" &&
  isNumbers(Reflect.get(value, "data")) &&
  (Reflect.get(value, "root") === undefined || isFitted(Reflect.get(value, "root")));

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/dist-fit-reference.json", import.meta.url), "utf8"));
const fits: unknown = isObject(fixture) ? Reflect.get(fixture, "fits") : undefined;
const grid: unknown = isObject(fixture) ? Reflect.get(fixture, "kstwo") : undefined;
assert.ok(Array.isArray(fits) && fits.length > 0 && fits.every(isFitCase));
assert.ok(Array.isArray(grid) && grid.length > 0 && grid.every(isNumbers));
const FITS = fits.filter(isFitCase);
const GRID = grid.filter(isNumbers);

const near = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + Number.MIN_VALUE;

/** The fit's spill beside its sample: loc written in where scipy was given floc. */
function fitTable({ data, dist, loc }: FitCase): CellValue[][] {
  const locText = loc === null ? "" : `, ${String(loc)}`;
  return spilledBeside(
    `=DIST.FIT(A1:A${data.length}, "${dist}"${locText})`,
    data.map((value) => [value]),
  );
}

/** KS.1SAMP's statistic and p value against `params`, or against its own fit when they are null. */
function ksAnswer({ data, dist }: FitCase, params: number[] | null): (CellValue | undefined)[] {
  const paramsText = params === null ? "" : `, {${params.map(String).join(", ")}}`;
  return spilledBeside(
    `=KS.1SAMP(A1:A${data.length}, "${dist}"${paramsText})`,
    data.map((value) => [value]),
  ).map((row) => row[1]);
}

const label = (fit: FitCase): string => `${fit.dist} n=${fit.data.length} loc=${String(fit.loc)}`;

/** The spill (params, loglik, aic): the parameters within `parameterTolerance`, loglik and aic within `tolerance`. */
function assertTable(table: CellValue[][], expected: Fitted, parameterTolerance: number, tolerance: number, fit: FitCase): void {
  const values = [...expected.params, expected.loglik, expected.aic];
  assert.equal(table.length, values.length, label(fit));
  values.forEach((value, at) => {
    const allowed = at < expected.params.length ? parameterTolerance : tolerance;
    assert.ok(near(table[at]?.[1], value, allowed) || table[at]?.[1] === value, `${label(fit)} row ${at}: ${String(table[at]?.[1])} vs ${value}`);
  });
}

describe(`DIST.FIT against scipy (${FITS.length} samples)`, () => {
  it("fits the closed forms to a few ulps", () => {
    FITS.filter((fit) => ["norm", "lognorm", "expon"].includes(fit.dist)).forEach((fit) => assertTable(fitTable(fit), fit, CLOSED_FORM, CLOSED_FORM, fit));
  });

  it("fits gamma's shape (and so its scale) where scipy's brentq stops, its likelihood to a few ulps", () => {
    FITS.filter((fit) => fit.dist === "gamma").forEach((fit) => assertTable(fitTable(fit), fit, GAMMA_SHAPE, CLOSED_FORM, fit));
  });

  it("fits Weibull at the root of its score, near scipy's optimizer and never below its likelihood", () => {
    FITS.filter((fit) => fit.dist === "weibull_min").forEach((fit) => {
      const table = fitTable(fit);
      assert.ok(fit.root, label(fit));
      assertTable(table, fit.root, CLOSED_FORM, CLOSED_FORM, fit);
      assert.ok(near(table[0]?.[1], fit.params[0] ?? 0, SCIPY_OPTIMIZER), label(fit));
      assert.ok(Number(table[3]?.[1]) >= fit.loglik - CLOSED_FORM * Math.abs(fit.loglik), label(fit));
    });
  });
});

describe("KS.1SAMP against scipy's kstest", () => {
  it("tests each sample against scipy's own parameters", () => {
    FITS.forEach((fit) => {
      const [statistic, pvalue] = ksAnswer(fit, fit.params);
      assert.ok(typeof statistic === "number" && Math.abs(statistic - fit.ks[0]) <= KS_STATISTIC, `${label(fit)}: ${String(statistic)}`);
      assert.ok(near(pvalue, fit.ks[1], KS_PVALUE), `${label(fit)}: ${String(pvalue)} vs ${fit.ks[1]}`);
    });
  });

  it("tests against its own fit where none are given (Weibull's at the root), for samples fitted with loc 0", () => {
    FITS.filter((fit) => fit.loc === null || (fit.loc === 0 && fit.dist !== "norm")).forEach((fit) => {
      const [statistic, pvalue] = ksAnswer(fit, null);
      const expected = fit.root?.ks ?? fit.ks;
      assert.ok(typeof statistic === "number" && Math.abs(statistic - expected[0]) <= KS_FITTED_STATISTIC, `${label(fit)}: ${String(statistic)}`);
      assert.ok(near(pvalue, expected[1], KS_FITTED_PVALUE), `${label(fit)}: ${String(pvalue)} vs ${expected[1]}`);
    });
  });
});

describe(`kstwo.sf and smirnov against scipy (${GRID.length} points over every branch)`, () => {
  it("agree within the double-double gap", () => {
    GRID.forEach(([n = 0, d = 0, tail = 0, oneSided = 0]) => {
      assert.ok(near(kolmogorovTail(n, d), tail, KSTWO), `kstwo n=${n} d=${d}: ${kolmogorovTail(n, d)} vs ${tail}`);
      assert.ok(near(smirnov(n, d), oneSided, KSTWO), `smirnov n=${n} d=${d}: ${smirnov(n, d)} vs ${oneSided}`);
    });
  });
});
