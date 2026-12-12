/**
 * DIST.FIT: maximum-likelihood fits as scipy.stats' `fit` makes them. norm fits loc and scale in closed
 * form (or scale alone with loc given); the others hold loc fixed (`floc`): lognorm and expon in closed
 * form, gamma's shape where log a − ψ(a) = log mean − mean log (scipy's brentq), Weibull's shape where its
 * score is 0 (scipy reaches it with a general optimizer and stops near it, never above its likelihood).
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import {
  areValidParameters,
  cumulative,
  logDensity,
  parameterNames,
  parametersOf,
  standardFamily,
  type FamilyParameters,
  type FitFamily,
} from "./distribution-fit-families";
import { kolmogorovOneSample, type KsResult } from "./ks-one-sample-math";
import { rootOfIncreasing } from "./increasingRoot";
import { LOCATION_SCALE_FITTERS } from "./location-scale-fits";
import { SHAPED_FITTERS } from "./shaped-fits";
import { numpyMean, numpySum } from "./numpy-sum";
import { digamma } from "./tinyShapeBeta";

/** A fit needs at least this many values. */
const MIN_VALUES = 2;
/** Where the search for Weibull's shape starts: the exponential's. */
const WEIBULL_START = 1;

export interface Fit {
  family: FitFamily;
  parameters: FamilyParameters;
  /** scipy's tuple: the shapes, if any, then loc and scale. */
  tuple: number[];
  logLikelihood: number;
  /** 2k − 2·loglik, k the parameters fitted (a fixed loc is not one). */
  aic: number;
}

/** norm.fit: the mean (or the loc given) and the root mean square deviation from it. */
function normal(values: number[], loc: number | null): FamilyParameters {
  const centre = loc ?? numpyMean(values);
  return { shapes: [], loc: centre, scale: Math.sqrt(numpyMean(values.map((x) => (x - centre) ** 2))) };
}

/** lognorm.fit(floc=loc): the logs' mean as log scale and their root mean square deviation as s; null with a value at or below loc. */
function lognormal(values: number[], loc: number): FamilyParameters | null {
  if (values.some((x) => x <= loc)) return null;
  const logs = values.map((x) => Math.log(x - loc));
  const scale = Math.exp(numpyMean(logs));
  return { shapes: [Math.sqrt(numpyMean(logs.map((log) => (log - Math.log(scale)) ** 2)))], loc, scale };
}

/** expon.fit(floc=loc): the mean less loc; null with a value below loc. */
const exponential = (values: number[], loc: number): FamilyParameters | null =>
  values.some((x) => x < loc) ? null : { shapes: [], loc, scale: numpyMean(values) - loc };

/** gamma.fit(floc=loc): a where log a − ψ(a) = log mean − mean log, from scipy's starting estimate; null with a value at or below loc. */
function gammaFit(values: number[], loc: number): FamilyParameters | null {
  if (values.some((x) => x <= loc)) return null;
  const shifted = loc === 0 ? values : values.map((x) => x - loc);
  const mean = numpyMean(shifted);
  const gap = Math.log(mean) - numpyMean(shifted.map(Math.log));
  const estimate = (3 - gap + Math.sqrt((gap - 3) ** 2 + 24 * gap)) / (12 * gap);
  const shape = gap > 0 ? rootOfIncreasing((a) => gap - (Math.log(a) - digamma(a)), estimate) : null;
  return shape === null ? null : { shapes: [shape], loc, scale: mean / shape };
}

/** Weibull's score in its shape c over logs of the values divided by the largest (the score does not
 *  change with the data's scale, and every power stays at most 1): increasing in c, 0 at the fit. */
const weibullScore = (logs: number[], meanLog: number) => (c: number) => {
  const powers = logs.map((log) => Math.exp(c * log));
  return powers.reduce((sum, power, at) => sum + power * (logs[at] ?? 0), 0) / powers.reduce((sum, power) => sum + power, 0) - 1 / c - meanLog;
};

/** weibull_min.fit(floc=loc) at the root of its score; null with a value at or below loc. */
function weibull(values: number[], loc: number): FamilyParameters | null {
  if (values.some((x) => x <= loc)) return null;
  const largest = values.reduce((most, x) => Math.max(most, x), -Infinity) - loc;
  const logs = values.map((x) => Math.log((x - loc) / largest));
  const shape = rootOfIncreasing(weibullScore(logs, numpyMean(logs)), WEIBULL_START);
  return shape === null ? null : { shapes: [shape], loc, scale: largest * numpyMean(logs.map((log) => Math.exp(shape * log))) ** (1 / shape) };
}

const FITTERS: Record<FitFamily, (values: number[], loc: number | null) => FamilyParameters | null> = {
  norm: normal,
  lognorm: (values, loc) => lognormal(values, loc ?? 0),
  expon: (values, loc) => exponential(values, loc ?? 0),
  gamma: (values, loc) => gammaFit(values, loc ?? 0),
  weibull_min: (values, loc) => weibull(values, loc ?? 0),
  ...LOCATION_SCALE_FITTERS,
  ...SHAPED_FITTERS,
};

/** numpy.sum of scipy's logpdf at the parameters. */
export const logLikelihood = (family: FitFamily, parameters: FamilyParameters, values: number[]): number =>
  numpySum(values.map((x) => logDensity(family, parameters, x)));

/** The tuple as scipy returns it from `fit`. */
const tupleOf = ({ shapes, loc, scale }: FamilyParameters): number[] => [...shapes, loc, scale];

/** How many parameters the fit chose: every one but loc, and loc too for a family that fits it when none is given. */
const freeCount = (family: FitFamily, loc: number | null): number => parameterNames(family).length - (standardFamily(family).fitsLoc && loc === null ? 0 : 1);

/** DIST.FIT's fit of `values`: #DIV/0! for fewer than two, #NUM! for a value outside the family's
 *  support above loc or a fit with no finite positive scale and shape (all values equal). */
export function fitDistribution(values: number[], family: FitFamily, loc: number | null): Fit | SpreadsheetError {
  if (values.length < MIN_VALUES) return DIV_ZERO_ERROR;
  const parameters = FITTERS[family](values, loc);
  if (parameters === null || !areValidParameters(family, parameters)) return NUM_ERROR;
  const fitted = logLikelihood(family, parameters, values);
  if (!Number.isFinite(fitted)) return NUM_ERROR;
  return { family, parameters, tuple: tupleOf(parameters), logLikelihood: fitted, aic: 2 * freeCount(family, loc) - 2 * fitted };
}

/** DIST.FIT's spill: the tuple's names and values, then loglik and aic. */
export const fitRows = (fit: Fit): (string | number)[][] => [
  ...parameterNames(fit.family).map((name, at) => [name, fit.tuple[at] ?? Number.NaN]),
  ["loglik", fit.logLikelihood],
  ["aic", fit.aic],
];

/** The parameters KS.1SAMP tests against: scipy's tuple named, or DIST.FIT's fit (loc 0) without one. */
function parametersToTest(values: number[], family: FitFamily, tuple: number[] | null): FamilyParameters | SpreadsheetError {
  if (tuple !== null) return parametersOf(family, tuple) ?? NUM_ERROR;
  const fit = fitDistribution(values, family, null);
  return isSpreadsheetErrorValue(fit) ? fit : fit.parameters;
}

/** KS.1SAMP's test of `values` against the family at scipy's `tuple`, or at DIST.FIT's fit when there
 *  is none: #DIV/0! without a value, #NUM! for a tuple of the wrong length or one scipy refuses. */
export function testAgainst(values: number[], family: FitFamily, tuple: number[] | null): KsResult | SpreadsheetError {
  if (values.length === 0) return DIV_ZERO_ERROR;
  const parameters = parametersToTest(values, family, tuple);
  if (isSpreadsheetErrorValue(parameters)) return parameters;
  if (!areValidParameters(family, parameters)) return NUM_ERROR;
  return kolmogorovOneSample(values, (x) => cumulative(family, parameters, x));
}

/** KS.1SAMP's spill. */
export const ksRows = ({ statistic, pvalue }: KsResult): (string | number)[][] => [
  ["statistic", statistic],
  ["pvalue", pvalue],
];
