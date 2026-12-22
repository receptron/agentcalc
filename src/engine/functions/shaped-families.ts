/**
 * scipy.stats' t, triang, pareto, genpareto and genextreme, written as scipy's `_logpdf`, `_cdf`, `_sf`
 * and `_ppf` are. genextreme keeps scipy's sign: its shape c is −ξ of the usual GEV, so c > 0 bounds the
 * support above (Weibull type) and c < 0 below (Fréchet type).
 */

import { boxcox1p, inverseBoxcox, inverseBoxcox1p } from "./box-cox-math";
import { studentCdf, studentLogDensity, studentQuantile } from "./distribution-math";
import { WHOLE_LINE, type Shapes, type StandardFamily } from "./standard-family";
import { scaledStudentQuantile } from "./student-reach-math";

const finiteShapes = (shapes: Shapes): boolean => shapes.every(Number.isFinite);

const t: StandardFamily = {
  shapes: ["df"],
  fitsLoc: true,
  support: WHOLE_LINE,
  logDensity: (y, [df = Number.NaN]) => studentLogDensity(y, df),
  cdf: (y, [df = Number.NaN]) => studentCdf(y, df),
  sf: (y, [df = Number.NaN]) => studentCdf(-y, df),
  ppf: (q, [df = Number.NaN]) => studentQuantile(q, df),
  scaledPpf: (q, [df = Number.NaN], scale) => scaledStudentQuantile(q, df, scale),
};

/** triang's density: rising to 2/c at the mode c, then falling to 0 at 1. */
function triangularDensity(y: number, c: number): number {
  if (c === 0) return 2 - 2 * y;
  if (y < c) return (2 * y) / c;
  return c === 1 ? 2 * y : (2 * (1 - y)) / (1 - c);
}

function triangularCdf(y: number, c: number): number {
  if (c === 0) return 2 * y - y * y;
  if (y < c) return (y * y) / c;
  return c === 1 ? y * y : (y * y - 2 * y + c) / (c - 1);
}

const triang: StandardFamily = {
  shapes: ["c"],
  fitsLoc: true,
  validShapes: ([c = Number.NaN]) => c >= 0 && c <= 1,
  support: () => [0, 1],
  logDensity: (y, [c = Number.NaN]) => Math.log(triangularDensity(y, c)),
  cdf: (y, [c = Number.NaN]) => triangularCdf(y, c),
  sf: (y, [c = Number.NaN]) => 1 - triangularCdf(y, c),
  ppf: (q, [c = Number.NaN]) => (q < c ? Math.sqrt(c * q) : 1 - Math.sqrt((1 - c) * (1 - q))),
};

const pareto: StandardFamily = {
  shapes: ["b"],
  fitsLoc: false,
  support: () => [1, Infinity],
  logDensity: (y, [b = Number.NaN]) => Math.log(b * y ** (-b - 1)),
  cdf: (y, [b = Number.NaN]) => 1 - y ** -b,
  sf: (y, [b = Number.NaN]) => y ** -b,
  ppf: (q, [b = Number.NaN]) => (1 - q) ** (-1 / b),
};

/** x·log1p(y) that is 0 at x = 0, as scipy's `xlog1py`. */
const xlog1py = (x: number, y: number): number => (x === 0 ? 0 : x * Math.log1p(y));

const genpareto: StandardFamily = {
  shapes: ["c"],
  fitsLoc: false,
  validShapes: finiteShapes,
  support: ([c = Number.NaN]) => [0, c < 0 ? -1 / c : Infinity],
  logDensity: (y, [c = Number.NaN]) => (c === 0 ? -y : -xlog1py(c + 1, c * y) / c),
  cdf: (y, [c = Number.NaN]) => -inverseBoxcox1p(-y, -c),
  sf: (y, [c = Number.NaN]) => inverseBoxcox(-y, -c),
  ppf: (q, [c = Number.NaN]) => -boxcox1p(-q, -c),
};

/** log(−log CDF) of genextreme: log1p(−cy)/c, −y at c = 0. */
const logLogCdf = (y: number, c: number): number => (c === 0 ? -y : Math.log1p(-c * y) / c);

/** genextreme's log-density from log t, t = 1 − cy (c ≠ 0): a chart that holds t's distance to the support's end
 *  exactly can pass it here without forming y. */
export const extremeLogDensityOfLog = (logT: number, c: number): number => {
  const logPower = logT / c;
  return -Math.exp(logPower) + logPower - logT;
};

function extremeLogDensity(y: number, c: number): number {
  const cy = c === 0 ? 0 : c * y;
  if (cy === 1 || cy === -Infinity) return c === 1 && y === 1 ? 0 : -Infinity;
  if (c === 0) return -Math.exp(-y) - y;
  return extremeLogDensityOfLog(Math.log1p(-cy), c);
}

/** genextreme's ppf from x = −log(−log q): −expm1(−cx)/c, x itself at c = 0. */
const extremeQuantile = (x: number, c: number): number => (c === 0 ? x : -Math.expm1(-c * x) / c);

const genextreme: StandardFamily = {
  shapes: ["c"],
  fitsLoc: true,
  validShapes: finiteShapes,
  support: ([c = Number.NaN]) => (c > 0 ? [-Infinity, 1 / c] : c < 0 ? [1 / c, Infinity] : [-Infinity, Infinity]),
  logDensity: (y, [c = Number.NaN]) => extremeLogDensity(y, c),
  cdf: (y, [c = Number.NaN]) => Math.exp(-Math.exp(logLogCdf(y, c))),
  sf: (y, [c = Number.NaN]) => -Math.expm1(-Math.exp(logLogCdf(y, c))),
  ppf: (q, [c = Number.NaN]) => extremeQuantile(-Math.log(-Math.log(q)), c),
};

export const SHAPED_FAMILIES = { t, triang, pareto, genpareto, genextreme } as const;
