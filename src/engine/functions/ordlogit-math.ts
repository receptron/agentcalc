/**
 * ORDLOGIT's rules, as statsmodels' `OrderedModel(y, X, distr).fit()`: an ordered logit or probit with no
 * constant, P(y ≤ k) = F(c_k − x·β), fitted here to the exact maximum by Newton's method over β and the
 * cut points, from β = 0 and the cut points of the classes' shares. statsmodels reports the cut points as
 * the first one then the logarithm of each increment, so the summary does too, with the covariance carried
 * over by the Jacobian of that change. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { normalCdf, normalDensity, normalQuantile } from "./distribution-math";
import { logistic } from "./logit-math";
import type { Matrix } from "./matrix-math";
import { likelihoodRows, nullLogLikelihood, type ClassDesign, type Names } from "./mnlogit-math";
import { inColumnUnits } from "./pairScale";
import { maximise, zeroCurvature, type Curvature } from "./newton-math";
import { testedTable, testedRow } from "./tested-coefficients-math";

type Read<T> = T | SpreadsheetError;

export const LINK_NAMES = ["logit", "probit"] as const;
export type LinkName = (typeof LINK_NAMES)[number];

/** A symmetric latent distribution: its CDF, density, the density's slope, and its quantile. */
interface Link {
  cdf: (z: number) => number;
  density: (z: number) => number;
  slope: (z: number) => number;
  quantile: (p: number) => number;
}

const LINKS: Record<LinkName, Link> = {
  logit: {
    cdf: logistic,
    density: (z) => logistic(z) * logistic(-z),
    slope: (z) => logistic(z) * logistic(-z) * (logistic(-z) - logistic(z)),
    quantile: (p) => Math.log(p / (1 - p)),
  },
  probit: { cdf: normalCdf, density: normalDensity, slope: (z) => -z * normalDensity(z), quantile: normalQuantile },
};

/** A fit: β then statsmodels' threshold parameters, their covariance, the cut points and the log-likelihood. */
export interface OrdinalFit {
  parameters: number[];
  covariance: Matrix;
  cuts: number[];
  logLikelihood: number;
}

/** F(b) − F(a), taken in the upper tail when both lie above 0 so that it keeps its digits. */
const between = (link: Link, a: number, b: number): number => (a > 0 ? link.cdf(-a) - link.cdf(-b) : link.cdf(b) - link.cdf(a));

/** One bound of an observation's interval: where it lies, and the parameter its cut point is (null at ±∞). */
interface Bound {
  at: number;
  cut: number | null;
}

/** An observation's lower and upper bounds, c_(k−1) − η and c_k − η. */
function boundsOf(cuts: readonly number[], eta: number, code: number, width: number): [Bound, Bound] {
  const lower = code === 0 ? { at: -Infinity, cut: null } : { at: (cuts[code - 1] ?? 0) - eta, cut: width + code - 1 };
  const upper = code === cuts.length ? { at: Infinity, cut: null } : { at: (cuts[code] ?? 0) - eta, cut: width + code };
  return [lower, upper];
}

/** d(bound)/dθ: −x for β, 1 for its cut point. */
function boundGradient(row: readonly number[], bound: Bound, size: number): number[] {
  const gradient = Array.from({ length: size }, (_, j) => (j < row.length ? -(row[j] ?? 0) : 0));
  if (bound.cut !== null) gradient[bound.cut] = 1;
  return gradient;
}

const finiteOr0 = (value: number): number => (Number.isFinite(value) ? value : 0);

/** One observation's log-probability, gradient and information, added to the totals. */
function accumulate(state: Curvature, link: Link, row: readonly number[], [lower, upper]: [Bound, Bound]): void {
  const size = state.gradient.length;
  const probability = between(link, lower.at, upper.at);
  const [fa, fb] = [lower, upper].map((bound) => finiteOr0(link.density(bound.at)));
  const [sa, sb] = [lower, upper].map((bound) => finiteOr0(link.slope(bound.at)));
  const [ga, gb] = [lower, upper].map((bound) => boundGradient(row, bound, size));
  const [da, db] = [-(fa ?? 0) / probability, (fb ?? 0) / probability];
  const curvatures = { aa: (sa ?? 0) / probability + da * da, bb: -(sb ?? 0) / probability + db * db, ab: da * db };
  state.value += Math.log(probability);
  state.gradient.forEach((_, j) => (state.gradient[j] = (state.gradient[j] ?? 0) + da * (ga?.[j] ?? 0) + db * (gb?.[j] ?? 0)));
  state.information.forEach((target, j) =>
    target.forEach((_, h) => {
      const [aj, ah, bj, bh] = [ga?.[j] ?? 0, ga?.[h] ?? 0, gb?.[j] ?? 0, gb?.[h] ?? 0];
      target[h] = (target[h] ?? 0) + curvatures.aa * aj * ah + curvatures.bb * bj * bh + curvatures.ab * (aj * bh + bj * ah);
    }),
  );
}

/** The log-likelihood, its gradient and information over θ = (β, cut points); null where a probability is 0. */
function curvatureAt(data: ClassDesign, link: Link, theta: readonly number[]): Curvature | null {
  const width = data.design[0]?.length ?? 0;
  const cuts = theta.slice(width);
  const state = zeroCurvature(theta.length);
  data.design.forEach((row, i) => {
    const eta = row.reduce((sum, x, j) => sum + x * (theta[j] ?? 0), 0);
    accumulate(state, link, row, boundsOf(cuts, eta, data.codes[i] ?? 0, width));
  });
  return Number.isFinite(state.value) ? state : null;
}

/** statsmodels' start: β = 0 and each cut point the quantile of the classes' cumulative share. */
function startOf(data: ClassDesign, link: Link): number[] {
  const n = data.codes.length;
  const cuts = Array.from({ length: data.classes - 1 }, (_, k) => link.quantile(data.codes.filter((code) => code <= k).length / n));
  return [...(data.design[0] ?? []).map(() => 0), ...cuts];
}

const increasing = (cuts: readonly number[]): boolean => cuts.every((cut, k) => k === 0 || cut > (cuts[k - 1] ?? -Infinity));

/** The Jacobian of (β, c) ↦ (β, c₀, ln(c₁ − c₀), …), statsmodels' parameters. */
function jacobian(width: number, cuts: readonly number[]): Matrix {
  const size = width + cuts.length;
  return Array.from({ length: size }, (_row, row) =>
    Array.from({ length: size }, (_cell, col) => {
      if (row <= width) return row === col ? 1 : 0;
      const gap = (cuts[row - width] ?? 0) - (cuts[row - width - 1] ?? 0);
      if (col === row) return 1 / gap;
      return col === row - 1 ? -1 / gap : 0;
    }),
  );
}

const sandwich = (outer: Matrix, inner: Matrix): Matrix =>
  outer.map((left) =>
    outer.map((right) => inner.reduce((sum, row, j) => sum + (left[j] ?? 0) * row.reduce((acc, value, h) => acc + value * (right[h] ?? 0), 0), 0)),
  );

/** The maximum-likelihood fit; #NUM! for separated data. */
export function fitOrdinal(data: ClassDesign, linkName: LinkName): Read<OrdinalFit> {
  const link = LINKS[linkName];
  const width = data.design[0]?.length ?? 0;
  const maximum = maximise({ at: (theta) => curvatureAt(data, link, theta), feasible: (theta) => increasing(theta.slice(width)) }, startOf(data, link));
  if (isSpreadsheetErrorValue(maximum)) return maximum;
  const cuts = maximum.theta.slice(width);
  const parameters = [...maximum.theta.slice(0, width), ...cuts.map((cut, k) => (k === 0 ? cut : Math.log(cut - (cuts[k - 1] ?? 0))))];
  return { parameters, covariance: sandwich(jacobian(width, cuts), maximum.covariance), cuts, logLikelihood: maximum.value };
}

/** ORDLOGIT: the x coefficients then the threshold parameters (named lower/upper class, as statsmodels names
 *  them), each with its standard error, z, p and interval, then the summary rows. */
export function ordinalSummary(fit: OrdinalFit, data: ClassDesign, names: Names): CellValue[][] {
  const thresholds = names.classes.slice(1).map((label, k) => `${String(names.classes[k] ?? "")}/${String(label)}`);
  const rows = [...names.variables, ...thresholds].map((name, j) =>
    testedRow(
      name,
      inColumnUnits(fit.parameters[j] ?? 0, data.exponents, j),
      inColumnUnits(Math.sqrt(fit.covariance[j]?.[j] ?? Number.NaN), data.exponents, j),
      {
        df: null,
      },
    ),
  );
  const width = names.variables.length;
  const summary = likelihoodRows(fit.logLikelihood, nullLogLikelihood(data.codes, data.classes), data.codes.length, fit.parameters.length, width);
  return testedTable(names.yName, rows, summary, { df: null });
}
