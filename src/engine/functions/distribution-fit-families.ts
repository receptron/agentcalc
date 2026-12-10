/**
 * The distributions DIST.FIT and KS.1SAMP know, as scipy.stats names and parametrises them: each
 * family's parameter tuple (its shape, if any, then loc and scale), and its log-density and CDF of the
 * standardised y = (x − loc) / scale, written as scipy's `_logpdf` and `_cdf` are, so that a
 * log-likelihood and a KS statistic land where scipy's do.
 */

import { normalCdf } from "./distribution-math";
import { logGamma, regularizedGammaLower } from "./special-functions";

export type FitFamily = "norm" | "lognorm" | "expon" | "gamma" | "weibull_min";
export const FIT_FAMILIES: readonly FitFamily[] = ["norm", "lognorm", "expon", "gamma", "weibull_min"];

/** log √(2π), scipy's `_norm_pdf_logC`. */
const LOG_SQRT_2PI = Math.log(Math.sqrt(2 * Math.PI));
const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** x·log y that is 0 at x = 0, as scipy's `xlogy`. */
const xlogy = (x: number, y: number): number => (x === 0 ? 0 : x * Math.log(y));

interface Family {
  /** The shape's name in scipy's tuple, or null for a location-scale family. */
  shape: string | null;
  logDensity: (y: number, shape: number) => number;
  cdf: (y: number, shape: number) => number;
}

const FAMILIES: Record<FitFamily, Family> = {
  norm: { shape: null, logDensity: (y) => -(y * y) / 2 - LOG_SQRT_2PI, cdf: (y) => normalCdf(y) },
  lognorm: {
    shape: "s",
    logDensity: (y, s) => (y === 0 ? -Infinity : -(Math.log(y) ** 2) / (2 * s ** 2) - Math.log(s * y * SQRT_2PI)),
    cdf: (y, s) => (y <= 0 ? 0 : normalCdf(Math.log(y) / s)),
  },
  expon: { shape: null, logDensity: (y) => (y < 0 ? -Infinity : -y), cdf: (y) => (y <= 0 ? 0 : -Math.expm1(-y)) },
  gamma: {
    shape: "a",
    logDensity: (y, a) => (y < 0 ? -Infinity : xlogy(a - 1, y) - y - logGamma(a)),
    cdf: (y, a) => (y <= 0 ? 0 : regularizedGammaLower(a, y)),
  },
  weibull_min: {
    shape: "c",
    logDensity: (y, c) => (y < 0 ? -Infinity : Math.log(c) + xlogy(c - 1, y) - y ** c),
    cdf: (y, c) => (y <= 0 ? 0 : -Math.expm1(-(y ** c))),
  },
};

/** Whether the family has a shape parameter before loc and scale. */
export const hasShape = (family: FitFamily): boolean => FAMILIES[family].shape !== null;

/** The parameter tuple's names, as scipy returns it from `fit`. */
export function parameterNames(family: FitFamily): string[] {
  const shape = FAMILIES[family].shape;
  return shape === null ? ["loc", "scale"] : [shape, "loc", "scale"];
}

/** A family's parameters split from scipy's tuple: the shape (NaN for none), loc and scale. */
export interface FamilyParameters {
  shape: number;
  loc: number;
  scale: number;
}

/** The tuple's parameters named, or null when it is not as long as the family's. */
export function parametersOf(family: FitFamily, tuple: number[]): FamilyParameters | null {
  if (tuple.length !== parameterNames(family).length) return null;
  const [loc = Number.NaN, scale = Number.NaN] = tuple.slice(-2);
  return { shape: FAMILIES[family].shape === null ? Number.NaN : (tuple[0] ?? Number.NaN), loc, scale };
}

/** Whether scipy takes the parameters: a positive finite scale and shape, a finite loc. */
export const areValidParameters = (family: FitFamily, { shape, loc, scale }: FamilyParameters): boolean =>
  Number.isFinite(loc) && Number.isFinite(scale) && scale > 0 && (FAMILIES[family].shape === null || (Number.isFinite(shape) && shape > 0));

/** scipy's `logpdf(x, *params)`: the standardised log-density less log scale. */
export const logDensity = (family: FitFamily, { shape, loc, scale }: FamilyParameters, x: number): number =>
  FAMILIES[family].logDensity((x - loc) / scale, shape) - Math.log(scale);

/** scipy's `cdf(x, *params)`. */
export const cumulative = (family: FitFamily, { shape, loc, scale }: FamilyParameters, x: number): number => FAMILIES[family].cdf((x - loc) / scale, shape);
