/**
 * PLS and CCA: a Y block related to an X block by NIPALS, as scikit-learn's PLSRegression(scale=True) and
 * CCA fit them: both blocks centred and divided by their sample standard deviations, then one component at a
 * time, each component's X weights turned so the weight of largest magnitude is positive. PLS is mode A with
 * regression deflation; CCA is mode B (weights through the blocks' pseudo-inverses, Y's normalised) with
 * canonical deflation. Blocks are held as columns.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fitsInSheet } from "../cellArray";
import type { CellArray } from "../types";
import { correlation } from "./analysis-math";
import { numpyColumnMeans, numpyColumnStds } from "./numpyColumns";
import { alignedRows, type CompleteRows } from "./completeRows";
import { dot, leadingSign, timesSign, transpose } from "./linear-algebra-math";
import { distinctAfterFirst } from "./distinctAfterFirst";
import { finiteOrNum, inverse, multiply, type Matrix } from "./matrix-math";
import { singularValueDecomposition } from "./svd-math";

export type PlsPart = "coefficients" | "predictions" | "x_scores" | "y_scores" | "x_weights" | "x_loadings" | "y_loadings";
export const PLS_PARTS: readonly PlsPart[] = ["coefficients", "predictions", "x_scores", "y_scores", "x_weights", "x_loadings", "y_loadings"];
export type CcaPart = PlsPart | "correlations";
export const CCA_PARTS: readonly CcaPart[] = [...PLS_PARTS, "correlations"];

/** How a NIPALS method finds and removes each component. */
export interface NipalsMethod {
  /** Mode B: weights through the residual blocks' pseudo-inverses, Y's normalised; else mode A. */
  modeB: boolean;
  /** Canonical deflation: Y regressed on its own scores, and the count bounded by Y's width too. */
  canonical: boolean;
}

export const PLS_METHOD: NipalsMethod = { modeB: false, canonical: false };
export const CCA_METHOD: NipalsMethod = { modeB: true, canonical: true };

// scikit-learn's PLSRegression defaults: the power method's bound and its tolerance on the weights' squared change.
const MAX_ITERATIONS = 500;
const WEIGHT_TOLERANCE = 1e-6;
// A Y residual column below this many epsilons everywhere is zeroed before each component, as scikit-learn does.
const RESIDUAL_EPSILONS = 10;
// scikit-learn's _pinv2_old: singular values at or below this many epsilons times the largest count as zero.
const PINV_EPSILONS = 1e6;

interface ScaledBlock {
  /** Each column centred and divided by its spread. */
  columns: Matrix;
  means: number[];
  /** The sample standard deviation, or 1 for a column that never varies. */
  spreads: number[];
}

/** A block's columns centred and scaled, its means and spreads summed in numpy's order for the block's width, the spread
 *  taken about the centred column's own mean as numpy's std takes it; a column of one repeated value is centred to
 *  exactly 0 and divided by 1. */
function scaledBlock(columns: Matrix): ScaledBlock {
  const means = numpyColumnMeans(columns);
  const centred = columns.map((column, index) =>
    column.every((value) => value === column[0]) ? column.map(() => 0) : column.map((value) => value - (means[index] ?? 0)),
  );
  const spreads = numpyColumnStds(centred, 1).map((spread) => (spread === 0 ? 1 : spread));
  return { columns: centred.map((column, index) => column.map((value) => value / (spreads[index] ?? 1))), means, spreads };
}

/** Σⱼ weightⱼ · columnⱼ: the block times a vector of weights. */
const blockTimes = (columns: Matrix, weights: readonly number[]): number[] =>
  columns.reduce(
    (sum, column, index) => sum.map((value, row) => value + (weights[index] ?? 0) * (column[row] ?? 0)),
    (columns[0] ?? []).map(() => 0),
  );

/** Each column's dot product with a vector: the block transposed times it. */
const blockTransposeTimes = (columns: Matrix, vector: readonly number[]): number[] => columns.map((column) => dot(column, vector));

const dividedBy = (values: readonly number[], divisor: number): number[] => values.map((value) => value / divisor);

const squaredDistance = (left: readonly number[], right: readonly number[]): number =>
  left.reduce((sum, value, index) => sum + (value - (right[index] ?? 0)) ** 2, 0);

interface Weights {
  x: number[];
  y: number[];
}

interface PowerStep extends Weights {
  yScore: number[];
}

const normalised = (values: readonly number[]): number[] => dividedBy(values, Math.sqrt(dot(values, values)) + Number.EPSILON);

type Stepper = (yScore: readonly number[]) => PowerStep;

/** The Y score the turn's Y weights give, as scikit-learn divides it. */
const nextYScore = (y: Matrix, yWeights: number[]): number[] => dividedBy(blockTimes(y, yWeights), dot(yWeights, yWeights) + Number.EPSILON);

/** Mode A's turn of the power method on XᵀY, from a Y score. */
const modeAStepper =
  (x: Matrix, y: Matrix): Stepper =>
  (yScore) => {
    const xWeights = normalised(dividedBy(blockTransposeTimes(x, yScore), dot(yScore, yScore)));
    const xScore = blockTimes(x, xWeights);
    const yWeights = dividedBy(blockTransposeTimes(y, xScore), dot(xScore, xScore));
    return { x: xWeights, y: yWeights, yScore: nextYScore(y, yWeights) };
  };

type Applier = (vector: readonly number[]) => number[];

/** pinv(block)·vector as V·Σ⁺·(Uᵀ·vector) from the block's thin SVD, not through `pseudoInverse`, whose rows × rows identity right-hand side a tall block cannot afford;
 *  singular values at or below the cut times the largest count as 0. #NUM! when the SVD does not settle. */
function pseudoInverseApplier(columns: Matrix): Applier | SpreadsheetError {
  const svd = singularValueDecomposition(transpose(columns));
  if (isSpreadsheetErrorValue(svd)) return svd;
  const cutoff = PINV_EPSILONS * Number.EPSILON * Math.max(0, ...svd.values);
  const kept = svd.values.flatMap((value, k) => (value > cutoff ? [k] : []));
  const uColumns = transpose(svd.u);
  return (vector) => {
    const projected = kept.map((k) => dot(uColumns[k] ?? [], vector) / (svd.values[k] ?? 1));
    return svd.v.map((vRow) => kept.reduce((sum, k, index) => sum + (vRow[k] ?? 0) * (projected[index] ?? 0), 0));
  };
}

/** Mode B's turn, from the residual blocks' pseudo-inverses: X weights pinv(X)·y score, Y weights pinv(Y)·x
 *  score, both normalised; #NUM! when an SVD does not settle. */
function modeBStepper(x: Matrix, y: Matrix): Stepper | SpreadsheetError {
  const xPinv = pseudoInverseApplier(x);
  if (isSpreadsheetErrorValue(xPinv)) return xPinv;
  const yPinv = pseudoInverseApplier(y);
  if (isSpreadsheetErrorValue(yPinv)) return yPinv;
  return (yScore) => {
    const xWeights = normalised(xPinv(yScore));
    const xScore = blockTimes(x, xWeights);
    const yWeights = normalised(yPinv(xScore));
    return { x: xWeights, y: yWeights, yScore: nextYScore(y, yWeights) };
  };
}

/** Whether a turn moved X's weights off 0: only an exactly orthogonal start leaves them there. */
const movesWeights = (turn: PowerStep): boolean => turn.x.some((value) => value !== 0 && Number.isFinite(value));

/** The power method from a first turn: one turn when Y has one column; else until the X weights settle, or the bound. */
function converged(first: PowerStep, step: Stepper, oneColumn: boolean): PowerStep {
  const state: { step: PowerStep } = { step: first };
  Array.from({ length: MAX_ITERATIONS - 1 }).some(() => {
    if (oneColumn) return true;
    const previous = state.step.x;
    state.step = step(state.step.yScore);
    return squaredDistance(state.step.x, previous) < WEIGHT_TOLERANCE;
  });
  return state.step;
}

interface RankedPair {
  pair: PowerStep;
  strength: number;
}

/** How strongly a pair's X and Y scores correlate; −∞ where the correlation is an error. */
function pairStrength(x: Matrix, y: Matrix, pair: PowerStep): number {
  const value = correlation({ xs: blockTimes(x, pair.x), ys: blockTimes(y, pair.y) });
  return isSpreadsheetErrorValue(value) ? Number.NEGATIVE_INFINITY : value;
}

/** The converged pair from each start whose turn moves the X weights, run one at a time and only the most correlated
 *  kept (the earlier on a tie); undefined for none. */
function strongestStart(x: Matrix, y: Matrix, starts: readonly number[][], run: (start: number[]) => PowerStep | undefined): PowerStep | undefined {
  const best = starts.reduce<RankedPair | undefined>((kept, start) => {
    const pair = run(start);
    if (!pair) return kept;
    const strength = pairStrength(x, y, pair);
    return kept && kept.strength >= strength ? kept : { pair, strength };
  }, undefined);
  return best?.pair;
}

/** XᵀY's first singular vectors by the power method from Y's first column not all within ε of 0; undefined when
 *  every column is. In mode B a first column exactly orthogonal to X leaves the X weights at exactly 0 and defines
 *  no direction; the engine then runs every later column whose turn moves them, once for columns that are equal,
 *  and keeps the most correlated pair,
 *  the leading one, and answers #NUM! when none does. A start that rounding alone moves is followed, as scikit-learn
 *  follows it. Mode A keeps the first, as scikit-learn's PLS fails on an orthogonal start too. */
function firstWeights(x: Matrix, y: Matrix, method: NipalsMethod): Weights | undefined | SpreadsheetError {
  const starts = y.filter((column) => column.some((value) => Math.abs(value) > Number.EPSILON));
  if (starts.length === 0) return undefined;
  const step = method.modeB ? modeBStepper(x, y) : modeAStepper(x, y);
  if (isSpreadsheetErrorValue(step)) return step;
  const first = step(starts[0] ?? []);
  if (!method.modeB || movesWeights(first)) return converged(first, step, y.length === 1);
  const run = (start: number[]): PowerStep | undefined => {
    const turn = step(start);
    return movesWeights(turn) ? converged(turn, step, y.length === 1) : undefined;
  };
  return strongestStart(x, y, distinctAfterFirst(starts), run) ?? NUM_ERROR;
}

interface Component {
  xWeights: number[];
  yWeights: number[];
  xScores: number[];
  yScores: number[];
  xLoadings: number[];
  yLoadings: number[];
}

/** Y's residual with each column below the floor everywhere set to 0. */
const maskedResidual = (y: Matrix): Matrix =>
  y.map((column) => (column.every((value) => Math.abs(value) < RESIDUAL_EPSILONS * Number.EPSILON) ? column.map(() => 0) : column));

/** The next component of the residual blocks, its X weights turned so the largest is positive; undefined
 *  when Y's residual is all zero. Y's scores are divided by its weights' squared length only in mode A, and Y
 *  is regressed on its own scores in canonical deflation, on X's otherwise. */
function nextComponent(x: Matrix, y: Matrix, method: NipalsMethod): Component | undefined | SpreadsheetError {
  const weights = firstWeights(x, y, method);
  if (!weights || isSpreadsheetErrorValue(weights)) return weights;
  const sign = leadingSign(weights.x);
  const xWeights = weights.x.map((value) => timesSign(value, sign));
  const yWeights = weights.y.map((value) => timesSign(value, sign));
  const xScores = blockTimes(x, xWeights);
  const yScores = method.canonical ? blockTimes(y, yWeights) : dividedBy(blockTimes(y, yWeights), dot(yWeights, yWeights));
  const yRegressor = method.canonical ? yScores : xScores;
  return {
    xWeights,
    yWeights,
    xScores,
    yScores,
    xLoadings: dividedBy(blockTransposeTimes(x, xScores), dot(xScores, xScores)),
    yLoadings: dividedBy(blockTransposeTimes(y, yRegressor), dot(yRegressor, yRegressor)),
  };
}

/** The block less the outer product of scores and loadings. */
const deflated = (columns: Matrix, scores: readonly number[], loadings: readonly number[]): Matrix =>
  columns.map((column, index) => column.map((value, row) => value - (scores[row] ?? 0) * (loadings[index] ?? 0)));

interface Residuals {
  x: Matrix;
  y: Matrix;
  found: Component[];
}

/** `count` components by NIPALS on the scaled blocks; #NUM! when Y's residual is all zero before the last. */
function plsComponents(x: Matrix, y: Matrix, count: number, method: NipalsMethod): Component[] | SpreadsheetError {
  const fitted = Array.from({ length: count }).reduce<Residuals | SpreadsheetError>(
    (residuals) => {
      if (isSpreadsheetErrorValue(residuals)) return residuals;
      const masked = maskedResidual(residuals.y);
      const component = nextComponent(residuals.x, masked, method);
      if (!component) return NUM_ERROR;
      if (isSpreadsheetErrorValue(component)) return component;
      return {
        x: deflated(residuals.x, component.xScores, component.xLoadings),
        y: deflated(masked, method.canonical ? component.yScores : component.xScores, component.yLoadings),
        found: [...residuals.found, component],
      };
    },
    { x, y, found: [] },
  );
  return isSpreadsheetErrorValue(fitted) ? fitted : fitted.found;
}

/** The components' vectors of one kind as the columns of a matrix. */
const asColumns = (components: readonly Component[], kind: keyof Component): Matrix => transpose(components.map((component) => component[kind]));

/** W(PᵀW)⁻¹Qᵀ, rescaled to the raw blocks: one row per X column, one column per Y column. */
function rawCoefficients(components: readonly Component[], xBlock: ScaledBlock, yBlock: ScaledBlock): Matrix | SpreadsheetError {
  const weights = asColumns(components, "xWeights");
  const pairing = multiply(transpose(asColumns(components, "xLoadings")), weights);
  const inverted = isSpreadsheetErrorValue(pairing) ? pairing : inverse(pairing);
  const rotations = isSpreadsheetErrorValue(inverted) ? inverted : multiply(weights, inverted);
  const scaled = isSpreadsheetErrorValue(rotations) ? rotations : multiply(rotations, transpose(asColumns(components, "yLoadings")));
  if (isSpreadsheetErrorValue(scaled)) return scaled;
  return scaled.map((row, xIndex) => row.map((value, yIndex) => (value * (yBlock.spreads[yIndex] ?? 1)) / (xBlock.spreads[xIndex] ?? 1)));
}

/** Y's mean less X's mean through the coefficients: the prediction at X = 0. */
const interceptOf = (coefficients: Matrix, xBlock: ScaledBlock, yBlock: ScaledBlock): number[] =>
  yBlock.means.map((yMean, yIndex) => yMean - xBlock.means.reduce((sum, xMean, xIndex) => sum + xMean * (coefficients[xIndex]?.[yIndex] ?? 0), 0));

/** Each raw X row's prediction: its distance from X's mean through the coefficients, then Y's mean added. */
const predictionsOf = (rows: Matrix, coefficients: Matrix, xBlock: ScaledBlock, yBlock: ScaledBlock): Matrix =>
  rows.map((row) =>
    yBlock.means.map(
      (yMean, yIndex) => row.reduce((sum, value, xIndex) => sum + (value - (xBlock.means[xIndex] ?? 0)) * (coefficients[xIndex]?.[yIndex] ?? 0), 0) + yMean,
    ),
  );

interface PlsFit {
  xRows: Matrix;
  xBlock: ScaledBlock;
  yBlock: ScaledBlock;
  components: Component[];
}

/** The largest count: min(rows, X's columns), and Y's columns too in canonical deflation. */
export const countBound = (xRows: Matrix, yWidth: number, method: NipalsMethod): number =>
  Math.min(xRows.length, xRows[0]?.length ?? 0, method.canonical ? yWidth : Infinity);

/** The components of Y's columns on X's over the same rows: #DIV/0! for fewer than two rows, #NUM! for a count
 *  below 1 or past the bound, a Y residual that vanishes first, or a spread or other number past the largest. */
function plsFit(xRows: Matrix, yRows: Matrix, count: number, method: NipalsMethod): PlsFit | SpreadsheetError {
  if (xRows.length < 2) return DIV_ZERO_ERROR;
  if (count < 1 || count > countBound(xRows, yRows[0]?.length ?? 0, method)) return NUM_ERROR;
  const xBlock = scaledBlock(transpose(xRows));
  const yBlock = scaledBlock(transpose(yRows));
  if (![...xBlock.spreads, ...yBlock.spreads].every(Number.isFinite)) return NUM_ERROR;
  const components = plsComponents(xBlock.columns, yBlock.columns, count, method);
  if (isSpreadsheetErrorValue(components)) return components;
  const finite = finiteOrNum(components.flatMap((component) => Object.values(component)));
  return isSpreadsheetErrorValue(finite) ? finite : { xRows, xBlock, yBlock, components };
}

interface Regression {
  coefficients: Matrix;
  intercept: number[];
  predictions: Matrix;
}

/** The fit on the raw blocks, worked out only for the parts that need it; #NUM! when the coefficients would not
 *  fit in a sheet, or a number of it passes the largest. */
function regressionOf({ xRows, xBlock, yBlock, components }: PlsFit): Regression | SpreadsheetError {
  if (!fitsInSheet(xBlock.means.length + 1, yBlock.means.length)) return NUM_ERROR;
  const coefficients = rawCoefficients(components, xBlock, yBlock);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const intercept = interceptOf(coefficients, xBlock, yBlock);
  const predictions = predictionsOf(xRows, coefficients, xBlock, yBlock);
  const finite = finiteOrNum([intercept, ...coefficients, ...predictions]);
  return isSpreadsheetErrorValue(finite) ? finite : { coefficients, intercept, predictions };
}

export interface PlsRequest {
  /** The rows complete in X and Y together, X's columns first. */
  data: CompleteRows;
  /** X's width. */
  xWidth: number;
  /** Truncated already. */
  count: number;
  part: CcaPart;
  method: NipalsMethod;
}

/** Each kept row's scores, one per component, laid back onto the table's rows. */
const alignedComponents = (fit: PlsFit, kind: "xScores" | "yScores", data: CompleteRows): CellArray | SpreadsheetError =>
  alignedRows(asColumns(fit.components, kind), data, fit.components.length);

/** One row: the Pearson correlation of each component's X and Y scores; a component's error is the answer. */
function correlationsOf(components: readonly Component[]): CellArray | SpreadsheetError {
  const values = components.map(({ xScores, yScores }) => correlation({ xs: xScores, ys: yScores }));
  return values.find(isSpreadsheetErrorValue) ?? [values];
}

/** PLS's or CCA's answer for the part asked. */
export function plsTable({ data, xWidth, count, part, method }: PlsRequest): CellArray | SpreadsheetError {
  const fit = plsFit(
    data.rows.map((row) => row.slice(0, xWidth)),
    data.rows.map((row) => row.slice(xWidth)),
    count,
    method,
  );
  if (isSpreadsheetErrorValue(fit)) return fit;
  if (part === "correlations") return correlationsOf(fit.components);
  if (part === "coefficients" || part === "predictions") {
    const regression = regressionOf(fit);
    if (isSpreadsheetErrorValue(regression)) return regression;
    return part === "coefficients" ? [regression.intercept, ...regression.coefficients] : alignedRows(regression.predictions, data, data.width - xWidth);
  }
  if (part === "x_scores") return alignedComponents(fit, "xScores", data);
  if (part === "y_scores") return alignedComponents(fit, "yScores", data);
  if (part === "x_weights") return asColumns(fit.components, "xWeights");
  return asColumns(fit.components, part === "x_loadings" ? "xLoadings" : "yLoadings");
}
