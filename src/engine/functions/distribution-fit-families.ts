/**
 * The distributions DIST, DIST.FIT and KS.1SAMP know, as scipy.stats names and parametrises them: each
 * family's parameter tuple (its shapes, if any, then loc and scale), and its log-density, CDF, survival
 * function and quantile of the standardised y = (x − loc) / scale, written as scipy's private methods
 * are, so that a value, a log-likelihood and a KS statistic land where scipy's do.
 */

import { gammaQuantile, gammaUpperQuantile } from "./distribution-families-math";
import { normalCdf, normalQuantile } from "./distribution-math";
import { LOCATION_SCALE_FAMILIES } from "./location-scale-families";
import { SHAPED_FAMILIES } from "./shaped-families";
import { logGamma, regularizedGammaLower, regularizedGammaUpper } from "./special-functions";
import { intoSupport } from "./support-clamp";
import { locationPlusScaled } from "./location-scale-math";
import { truncnorm } from "./truncnorm-family";
import { HALF_LINE, WHOLE_LINE, type Shapes, type StandardFamily } from "./standard-family";

/** log √(2π), scipy's `_norm_pdf_logC`. */
const LOG_SQRT_2PI = Math.log(Math.sqrt(2 * Math.PI));
const SQRT_2PI = Math.sqrt(2 * Math.PI);
const HALF = 0.5;

/** x·log y that is 0 at x = 0, as scipy's `xlogy`. */
const xlogy = (x: number, y: number): number => (x === 0 ? 0 : x * Math.log(y));

const CLASSIC_FAMILIES = {
  norm: {
    shapes: [],
    fitsLoc: true,
    support: WHOLE_LINE,
    logDensity: (y) => -(y * y) / 2 - LOG_SQRT_2PI,
    cdf: (y) => normalCdf(y),
    sf: (y) => normalCdf(-y),
    ppf: (q) => normalQuantile(q),
  },
  lognorm: {
    shapes: ["s"],
    fitsLoc: false,
    support: HALF_LINE,
    logDensity: (y, [s = Number.NaN]) => (y === 0 ? -Infinity : -(Math.log(y) ** 2) / (2 * s ** 2) - Math.log(s * y * SQRT_2PI)),
    cdf: (y, [s = Number.NaN]) => (y <= 0 ? 0 : normalCdf(Math.log(y) / s)),
    sf: (y, [s = Number.NaN]) => normalCdf(-Math.log(y) / s),
    ppf: (q, [s = Number.NaN]) => Math.exp(s * normalQuantile(q)),
  },
  expon: {
    shapes: [],
    fitsLoc: false,
    support: HALF_LINE,
    logDensity: (y) => (y < 0 ? -Infinity : -y),
    cdf: (y) => (y <= 0 ? 0 : -Math.expm1(-y)),
    sf: (y) => Math.exp(-y),
    ppf: (q) => -Math.log1p(-q),
  },
  gamma: {
    shapes: ["a"],
    fitsLoc: false,
    support: HALF_LINE,
    logDensity: (y, [a = Number.NaN]) => (y < 0 ? -Infinity : xlogy(a - 1, y) - y - logGamma(a)),
    cdf: (y, [a = Number.NaN]) => (y <= 0 ? 0 : regularizedGammaLower(a, y)),
    sf: (y, [a = Number.NaN]) => regularizedGammaUpper(a, y),
    // 1 − q is exact above ½, and the upper tail keeps the digits the flat CDF loses there.
    ppf: (q, [a = Number.NaN]) => (q > HALF ? gammaUpperQuantile(1 - q, a, 1) : gammaQuantile(q, a, 1)),
  },
  weibull_min: {
    shapes: ["c"],
    fitsLoc: false,
    support: HALF_LINE,
    logDensity: (y, [c = Number.NaN]) => (y < 0 ? -Infinity : Math.log(c) + xlogy(c - 1, y) - y ** c),
    cdf: (y, [c = Number.NaN]) => (y <= 0 ? 0 : -Math.expm1(-(y ** c))),
    sf: (y, [c = Number.NaN]) => Math.exp(-(y ** c)),
    ppf: (q, [c = Number.NaN]) => (-Math.log1p(-q)) ** (1 / c),
  },
} satisfies Record<string, StandardFamily>;

const ALL_FAMILIES = { ...CLASSIC_FAMILIES, ...LOCATION_SCALE_FAMILIES, ...SHAPED_FAMILIES, truncnorm };

export type FitFamily = keyof typeof ALL_FAMILIES;
export const FIT_FAMILIES: readonly FitFamily[] = [
  "norm",
  "lognorm",
  "expon",
  "gamma",
  "weibull_min",
  "cauchy",
  "laplace",
  "logistic",
  "uniform",
  "gumbel_r",
  "gumbel_l",
  "rayleigh",
  "t",
  "triang",
  "pareto",
  "genpareto",
  "genextreme",
  "truncnorm",
];

/** The families as a description writes them: "norm", "lognorm", … or "truncnorm". */
export const FAMILIES_TEXT = `${FIT_FAMILIES.slice(0, -1)
  .map((family) => `"${family}"`)
  .join(", ")} or "${FIT_FAMILIES.at(-1) ?? ""}"`;

const FAMILIES: Record<FitFamily, StandardFamily> = ALL_FAMILIES;

/** A family as scipy's private methods see it. */
export const standardFamily = (family: FitFamily): StandardFamily => FAMILIES[family];

/** How many shapes come before loc and scale in the family's tuple. */
export const shapeCount = (family: FitFamily): number => FAMILIES[family].shapes.length;

/** The parameter tuple's names, as scipy returns it from `fit`. */
export const parameterNames = (family: FitFamily): string[] => [...FAMILIES[family].shapes, "loc", "scale"];

/** A family's parameters split from scipy's tuple: the shapes (none for a location-scale family), loc and scale. */
export interface FamilyParameters {
  shapes: Shapes;
  loc: number;
  scale: number;
}

/** The tuple's parameters named, or null when it is not as long as the family's. */
export function parametersOf(family: FitFamily, tuple: readonly number[]): FamilyParameters | null {
  if (tuple.length !== parameterNames(family).length) return null;
  const [loc = Number.NaN, scale = Number.NaN] = tuple.slice(-2);
  return { shapes: tuple.slice(0, -2), loc, scale };
}

const positiveShapes = (shapes: Shapes): boolean => shapes.every((shape) => Number.isFinite(shape) && shape > 0);

/** Whether scipy takes the parameters: a positive finite scale, a finite loc, and shapes its `_argcheck` takes. */
export const areValidParameters = (family: FitFamily, { shapes, loc, scale }: FamilyParameters): boolean =>
  Number.isFinite(loc) && Number.isFinite(scale) && scale > 0 && (FAMILIES[family].validShapes ?? positiveShapes)(shapes);

/** scipy's `logpdf(x, *params)` at each x: the standardised log-density less log scale, −∞ outside the support, with
 *  the work that depends on the parameters alone done once. */
export function logDensities(family: FitFamily, { shapes, loc, scale }: FamilyParameters, xs: readonly number[]): number[] {
  const standard = FAMILIES[family];
  const at = standard.logDensityFor?.(shapes) ?? ((y: number) => standard.logDensity(y, shapes));
  const [lower, upper] = standard.support(shapes);
  const logScale = Math.log(scale);
  return xs.map((x) => {
    const y = (x - loc) / scale;
    return y >= lower && y <= upper ? at(y) - logScale : -Infinity;
  });
}

/** scipy's `logpdf(x, *params)` at one x. */
export const logDensity = (family: FitFamily, parameters: FamilyParameters, x: number): number => logDensities(family, parameters, [x])[0] ?? -Infinity;

/** scipy's `cdf(x, *params)`: 0 at or below the support, 1 at or above it. */
export function cumulative(family: FitFamily, { shapes, loc, scale }: FamilyParameters, x: number): number {
  const y = (x - loc) / scale;
  const [lower, upper] = FAMILIES[family].support(shapes);
  if (y <= lower) return 0;
  return y >= upper ? 1 : FAMILIES[family].cdf(y, shapes);
}

/** scipy's `sf(x, *params)`: 1 at or below the support, 0 at or above it. */
function survival(family: FitFamily, { shapes, loc, scale }: FamilyParameters, x: number): number {
  const y = (x - loc) / scale;
  const [lower, upper] = FAMILIES[family].support(shapes);
  if (y <= lower) return 1;
  return y >= upper ? 0 : FAMILIES[family].sf(y, shapes);
}

/** scipy's `ppf(q, *params)`: the support's ends at 0 and 1, NaN outside [0, 1], and never outside the support. */
function quantile(family: FitFamily, { shapes, loc, scale }: FamilyParameters, q: number): number {
  if (!(q >= 0 && q <= 1)) return Number.NaN;
  const [lower, upper] = FAMILIES[family].support(shapes);
  const y = q === 0 ? lower : q === 1 ? upper : intoSupport(FAMILIES[family].ppf(q, shapes), lower, upper);
  const { scaledPpf } = FAMILIES[family];
  return Number.isNaN(y) && scaledPpf ? loc + scaledPpf(q, shapes, scale) : locationPlusScaled(loc, scale, y);
}

export const DISTRIBUTION_KINDS = ["pdf", "cdf", "sf", "ppf"] as const;
export type DistributionKind = (typeof DISTRIBUTION_KINDS)[number];

const VALUES: Record<DistributionKind, (family: FitFamily, parameters: FamilyParameters, x: number) => number> = {
  pdf: (family, parameters, x) => Math.exp(logDensity(family, parameters, x)),
  cdf: cumulative,
  sf: survival,
  ppf: quantile,
};

/** scipy's `<dist>.<kind>(x, *params)`. */
export const distributionValue = (kind: DistributionKind, family: FitFamily, parameters: FamilyParameters, x: number): number =>
  VALUES[kind](family, parameters, x);

/** The parameters of scipy's positional call: the family's shapes, then loc and scale,
 *  which default to 0 and 1; null for fewer numbers than shapes, or more than the whole tuple. */
export function calledParameters(family: FitFamily, given: readonly number[]): FamilyParameters | null {
  const shapes = shapeCount(family);
  if (given.length < shapes || given.length > shapes + 2) return null;
  return parametersOf(family, [...given.slice(0, shapes), given[shapes] ?? 0, given[shapes + 1] ?? 1]);
}
