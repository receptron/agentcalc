/**
 * scipy.stats' cauchy, laplace, logistic, uniform, gumbel_r, gumbel_l and rayleigh, written as scipy's
 * `_logpdf`, `_cdf`, `_sf` and `_ppf` are (the same branches and the same log1p and expm1), so that
 * their values land where scipy's do.
 */

import { HALF_LINE, WHOLE_LINE, type StandardFamily } from "./standard-family";

const LOG_PI = Math.log(Math.PI);
const HALF = 0.5;
/** Where scipy's logit leaves log(q / (1 − q)) for log1p(s) − log1p(−s), s = 2(q − ½). */
const LOGIT_CENTRE: readonly [number, number] = [0.3, 0.65];

/** scipy.special.expit. */
const expit = (y: number): number => 1 / (1 + Math.exp(-y));

/** scipy.special.logit. */
function logit(q: number): number {
  if (q < LOGIT_CENTRE[0] || q > LOGIT_CENTRE[1]) return Math.log(q / (1 - q));
  const s = 2 * (q - HALF);
  return Math.log1p(s) - Math.log1p(-s);
}

/** Boost's Cauchy quantile, which scipy calls: −1 / tan(πq) with q folded into (−½, ½]. */
function cauchyQuantile(q: number): number {
  const folded = q > HALF ? q - 1 : q;
  return folded === HALF ? 0 : -1 / Math.tan(Math.PI * folded);
}

const cauchy: StandardFamily = {
  shape: null,
  fitsLoc: true,
  support: WHOLE_LINE,
  logDensity: (y) => {
    const size = Math.abs(y);
    return size < 1 ? -LOG_PI - Math.log1p(size ** 2) : -LOG_PI - (2 * Math.log(size) + Math.log1p((1 / size) ** 2));
  },
  cdf: (y) => Math.atan2(1, -y) / Math.PI,
  sf: (y) => Math.atan2(1, y) / Math.PI,
  ppf: cauchyQuantile,
};

const laplaceCdf = (y: number): number => (y > 0 ? 1 - HALF * Math.exp(-y) : HALF * Math.exp(y));

const laplace: StandardFamily = {
  shape: null,
  fitsLoc: true,
  support: WHOLE_LINE,
  logDensity: (y) => Math.log(HALF * Math.exp(-Math.abs(y))),
  cdf: laplaceCdf,
  sf: (y) => laplaceCdf(-y),
  ppf: (q) => (q > HALF ? -Math.log(2 * (1 - q)) : Math.log(2 * q)),
};

const logistic: StandardFamily = {
  shape: null,
  fitsLoc: true,
  support: WHOLE_LINE,
  logDensity: (y) => -Math.abs(y) - 2 * Math.log1p(Math.exp(-Math.abs(y))),
  cdf: expit,
  sf: (y) => expit(-y),
  ppf: logit,
};

const uniform: StandardFamily = {
  shape: null,
  fitsLoc: true,
  support: () => [0, 1],
  logDensity: () => 0,
  cdf: (y) => y,
  sf: (y) => 1 - y,
  ppf: (q) => q,
};

const gumbelRight: StandardFamily = {
  shape: null,
  fitsLoc: true,
  support: WHOLE_LINE,
  logDensity: (y) => -y - Math.exp(-y),
  cdf: (y) => Math.exp(-Math.exp(-y)),
  sf: (y) => -Math.expm1(-Math.exp(-y)),
  ppf: (q) => -Math.log(-Math.log(q)),
};

const gumbelLeft: StandardFamily = {
  shape: null,
  fitsLoc: true,
  support: WHOLE_LINE,
  logDensity: (y) => y - Math.exp(y),
  cdf: (y) => -Math.expm1(-Math.exp(y)),
  sf: (y) => Math.exp(-Math.exp(y)),
  ppf: (q) => Math.log(-Math.log1p(-q)),
};

const rayleigh: StandardFamily = {
  shape: null,
  fitsLoc: false,
  support: HALF_LINE,
  logDensity: (y) => Math.log(y) - HALF * y * y,
  cdf: (y) => -Math.expm1(-HALF * y ** 2),
  sf: (y) => Math.exp(-HALF * y * y),
  ppf: (q) => Math.sqrt(-2 * Math.log1p(-q)),
};

export const LOCATION_SCALE_FAMILIES = { cauchy, laplace, logistic, uniform, gumbel_r: gumbelRight, gumbel_l: gumbelLeft, rayleigh } as const;
