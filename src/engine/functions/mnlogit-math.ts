/**
 * MNLOGIT's rules, as statsmodels' `MNLogit(y, add_constant(X)).fit()`: a multinomial logit over a
 * constant and the x columns, the first class the reference, fitted by Newton's method from zeros, and
 * its summary: per non-reference class each coefficient with its standard error, z, p and 95% interval,
 * then the pseudo R², the log-likelihood, the null log-likelihood, the likelihood-ratio test's p, the
 * observations and the degrees of freedom. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import type { Label } from "./metric-pairs-math";
import { maximise, zeroCurvature, type Curvature } from "./newton-math";
import { testedBlocks, testedRowInUnits, type TestedBlock } from "./tested-coefficients-math";

import { scaledLinear } from "./logit-math";
import { inColumnUnits } from "./pairScale";

type Read<T> = T | SpreadsheetError;

/** The observations: each one's class index (0 the reference) and its design row, the constant first, each column
 *  divided by 2 to the power `exponents` gives it (0 for the constant), so the fit does not depend on its units. */
export interface ClassDesign {
  codes: number[];
  design: number[][];
  classes: number;
  exponents: number[];
}

/** A fit: per non-reference class its coefficients in the design's order, the covariance over them class
 *  by class, and the log-likelihood. */
export interface MultinomialFit {
  coefficients: number[][];
  covariance: number[][];
  logLikelihood: number;
}

const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, j) => sum + value * (right[j] ?? 0), 0);

/** Each class's linear predictor at a row, the reference's 0, less their log-sum-exp: log-probabilities. */
function logProbabilities(row: readonly number[], coefficients: readonly number[][]): number[] {
  const etas = [0, ...coefficients.map((beta) => dot(row, beta))];
  const top = Math.max(...etas);
  const total = top + Math.log(etas.reduce((sum, eta) => sum + Math.exp(eta - top), 0));
  return etas.map((eta) => eta - total);
}

/** θ, class by class, as one coefficient vector per non-reference class. */
const unflattened = (theta: readonly number[], width: number, classes: number): number[][] =>
  Array.from({ length: classes - 1 }, (_, m) => theta.slice(m * width, (m + 1) * width));

/** The log-likelihood, its gradient and its information matrix at θ. */
function curvatureAt({ codes, design, classes }: ClassDesign, theta: readonly number[]): Curvature {
  const width = design[0]?.length ?? 0;
  const coefficients = unflattened(theta, width, classes);
  const state = zeroCurvature(theta.length);
  design.forEach((row, i) => {
    const logs = logProbabilities(row, coefficients);
    const code = codes[i] ?? 0;
    state.value += logs[code] ?? 0;
    const shares = logs.slice(1).map(Math.exp);
    accumulate(state, row, shares, code);
  });
  return state;
}

/** One observation's share of the gradient Xᵀ(y − p) and the information Σ p_m(δ_ml − p_l) x xᵀ. */
function accumulate(state: Curvature, row: readonly number[], shares: readonly number[], code: number): void {
  const width = row.length;
  shares.forEach((share, m) => {
    const residual = (code === m + 1 ? 1 : 0) - share;
    row.forEach((x, j) => (state.gradient[m * width + j] = (state.gradient[m * width + j] ?? 0) + x * residual));
    shares.forEach((other, l) => {
      const weight = share * ((m === l ? 1 : 0) - other);
      row.forEach((x, j) => row.forEach((z, h) => addTo(state.information, m * width + j, l * width + h, weight * x * z)));
    });
  });
}

function addTo(matrix: number[][], row: number, col: number, value: number): void {
  const target = matrix[row];
  if (target) target[col] = (target[col] ?? 0) + value;
}

/** The maximum-likelihood fit from zeros; #NUM! for separated data. */
export function fitMultinomial(data: ClassDesign): Read<MultinomialFit> {
  const width = data.design[0]?.length ?? 0;
  const start = Array.from({ length: (data.classes - 1) * width }, () => 0);
  const maximum = maximise({ at: (theta) => curvatureAt(data, theta) }, start);
  if (isSpreadsheetErrorValue(maximum)) return maximum;
  return { coefficients: unflattened(maximum.theta, width, data.classes), covariance: maximum.covariance, logLikelihood: maximum.value };
}

/** The constant-only log-likelihood: Σ n_k ln(n_k / n) over the classes. */
export function nullLogLikelihood(codes: readonly number[], classes: number): number {
  const counts = Array.from({ length: classes }, (_, k) => codes.filter((code) => code === k).length);
  return counts.reduce((sum, count) => (count > 0 ? sum + count * Math.log(count / codes.length) : sum), 0);
}

/** The rows under the coefficient blocks, as statsmodels' discrete summaries head them. */
export function likelihoodRows(
  logLikelihood: number,
  nullLikelihood: number,
  observations: number,
  parameters: number,
  modelDegrees: number,
): [string, number][] {
  return [
    ["Pseudo R-squ.", 1 - logLikelihood / nullLikelihood],
    ["Log-Likelihood", logLikelihood],
    ["LL-Null", nullLikelihood],
    ["LLR p-value", modelDegrees > 0 ? chiSquareUpper(2 * (logLikelihood - nullLikelihood), modelDegrees) : Number.NaN],
    ["No. Observations", observations],
    ["Df Residuals", observations - parameters],
    ["Df Model", modelDegrees],
  ];
}

/** What a summary names: the outcome, the classes in order, and the x variables. */
export interface Names {
  yName: CellValue;
  classes: Label[];
  variables: CellValue[];
}

const blockName = (yName: CellValue, label: Label): string => `${yName === "" ? "y" : String(yName)}=${String(label)}`;

/** MNLOGIT: a block per non-reference class (named y=class) of LOGIT's coefficient rows, then the summary rows. */
export function multinomialSummary(fit: MultinomialFit, data: ClassDesign, names: Names): CellValue[][] {
  const width = data.design[0]?.length ?? 0;
  const labels = ["const", ...names.variables];
  const blocks: TestedBlock[] = fit.coefficients.map((beta, m) => ({
    name: blockName(names.yName, names.classes[m + 1] ?? ""),
    rows: labels.map((label, j) => {
      const error = Math.sqrt(fit.covariance[m * width + j]?.[m * width + j] ?? Number.NaN);
      return testedRowInUnits(label, beta[j] ?? 0, error, { df: null }, data.exponents[j] ?? 0);
    }),
  }));
  const parameters = fit.coefficients.length * width;
  const rows = likelihoodRows(
    fit.logLikelihood,
    nullLogLikelihood(data.codes, data.classes),
    data.codes.length,
    parameters,
    parameters - fit.coefficients.length,
  );
  return testedBlocks(blocks, rows, { df: null });
}

/** MNLOGIT's part "coef": the coefficients alone, a column per non-reference class, as statsmodels' params. */
export function multinomialCoefficients(fit: MultinomialFit, data: ClassDesign, names: Names): CellValue[][] {
  const labels = ["const", ...names.variables];
  const columns = labels.map((label, j) => [label].concat(fit.coefficients.map((beta) => inColumnUnits(beta[j] ?? 0, data.exponents, j))));
  return [[names.yName, ...names.classes.slice(1)], ...columns];
}

/** Each class's probability at one row of x in its own units, the constant first, with the fit's exponents; the
 *  reference class first. */
export const classProbabilities = (fit: MultinomialFit, row: readonly number[], exponents: readonly number[]): number[] =>
  sharesOf([0, ...fit.coefficients.map((beta) => scaledLinear(row, beta, exponents))]);

/** e^(η − top) over their sum, so the shares add to 1 however large η is. A single η of +∞ takes the whole share (−∞
 *  takes none); more than one +∞ leaves no class decided (NaN). */
function sharesOf(etas: readonly number[]): number[] {
  const winners = etas.filter((eta) => eta === Infinity).length;
  if (etas.some(Number.isNaN) || winners > 1) return etas.map(() => Number.NaN);
  if (winners === 1) return etas.map((eta) => (eta === Infinity ? 1 : 0));
  const top = Math.max(...etas);
  const weights = etas.map((eta) => Math.exp(eta - top));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => weight / total);
}
