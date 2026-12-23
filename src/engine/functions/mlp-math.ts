/**
 * MLP's network: scikit-learn 1.10.0's MLPClassifier / MLPRegressor(solver="lbfgs") from given weights. The forward pass,
 * the loss with alpha's L2 penalty and the backpropagated gradient work on the weights packed as _pack packs them (each
 * layer's coefficients row by row, then each layer's intercepts); lbfgsb-math.ts minimises the loss. Pure.
 */

import { dot } from "./linear-algebra-math";
import { lbfgsb } from "./lbfgsb-math";
import type { Matrix } from "./matrix-math";
import { numpyMean, numpySum } from "./numpy-sum";

export const ACTIVATIONS = ["relu", "tanh", "logistic", "identity"] as const;
export type Activation = (typeof ACTIVATIONS)[number];
export type OutputActivation = "identity" | "logistic" | "softmax";

// MLPClassifier's and MLPRegressor's alpha, tol and max_iter.
const ALPHA = 1e-4;
const TOLERANCE = 1e-4;
export const MAX_ITERATIONS = 200;
// log_loss clips probabilities to [ε, 1 − ε] for float64.
const CLIP = Number.EPSILON;

/** The layer widths, input first and output last, and each layer's activation. */
export interface Network {
  sizes: number[];
  hidden: Activation;
  output: OutputActivation;
}

interface Layers {
  coefs: Matrix[];
  intercepts: number[][];
}

/** The weights a network packs: each layer's (fan-in + 1) × fan-out. */
export const parameterCount = (sizes: readonly number[]): number => sizes.slice(1).reduce((sum, out, i) => sum + ((sizes[i] ?? 0) + 1) * out, 0);

/** _unpack: the coefficient matrices, row by row from the start, then the intercepts. */
function unpacked(packed: readonly number[], sizes: readonly number[]): Layers {
  const at = { offset: 0 };
  const take = (count: number): number[] => packed.slice(at.offset, (at.offset += count));
  const coefs = sizes.slice(1).map((out, i) => Array.from({ length: sizes[i] ?? 0 }, () => take(out)));
  return { coefs, intercepts: sizes.slice(1).map((out) => take(out)) };
}

const packed = ({ coefs, intercepts }: Layers): number[] => [...coefs.flatMap((coef) => coef.flat()), ...intercepts.flat()];

/** scipy's expit. */
const logistic = (value: number): number => 1 / (1 + Math.exp(-value));

/** A hidden or output activation on one row. */
function activated(row: number[], activation: Activation | OutputActivation): number[] {
  if (activation === "relu") return row.map((value) => Math.max(value, 0));
  if (activation === "tanh") return row.map(Math.tanh);
  if (activation === "logistic") return row.map(logistic);
  if (activation === "softmax") {
    const top = row.reduce((largest, value) => Math.max(largest, value), -Infinity);
    const exps = row.map((value) => Math.exp(value - top));
    const total = numpySum(exps);
    return exps.map((value) => value / total);
  }
  return row;
}

/** input · coef + intercept, row by row. */
const affine = (input: Matrix, coef: Matrix, intercept: readonly number[]): Matrix =>
  input.map((row) => intercept.map((bias, j) => row.reduce((sum, value, k) => sum + value * (coef[k]?.[j] ?? 0), 0) + bias));

/** _forward_pass: every layer's activations, the input first. */
function forward(x: Matrix, layers: Layers, network: Network): Matrix[] {
  const last = layers.coefs.length - 1;
  return layers.coefs.reduce<Matrix[]>(
    (activations, coef, i) => {
      const z = affine(activations[i] ?? [], coef, layers.intercepts[i] ?? []);
      return [...activations, z.map((row) => activated(row, i === last ? network.output : network.hidden))];
    },
    [x],
  );
}

/** np.sum(·, axis=0): numpy adds down one column pairwise, down several row by row. */
function columnSums(matrix: Matrix): number[] {
  const width = matrix[0]?.length ?? 0;
  if (width === 1) return [numpySum(matrix.map((row) => row[0] ?? 0))];
  return matrix.reduce<number[]>(
    (total, row) => total.map((value, c) => value + (row[c] ?? 0)),
    Array.from({ length: width }, () => 0),
  );
}

const columnMeans = (matrix: Matrix): number[] => columnSums(matrix).map((sum) => sum / matrix.length);

const clipped = (p: number): number => Math.min(Math.max(p, CLIP), 1 - CLIP);
const xlogy = (x: number, y: number): number => (x === 0 ? 0 : x * Math.log(y));

/** The loss before the penalty: half the mean squared error, or the binary or multiclass log loss. */
function dataLoss(y: Matrix, out: Matrix, output: OutputActivation): number {
  if (output === "identity") return 0.5 * numpyMean(columnMeans(out.map((row, i) => row.map((p, c) => ((y[i]?.[c] ?? 0) - p) ** 2))));
  const terms = out.map((row, i) =>
    row.map((p, c) => {
      const truth = y[i]?.[c] ?? 0;
      return output === "logistic" ? xlogy(truth, clipped(p)) + xlogy(1 - truth, 1 - clipped(p)) : xlogy(truth, clipped(p));
    }),
  );
  return -numpySum(columnMeans(terms));
}

/** The derivative of a hidden activation, from its output z, applied to the backpropagated delta. */
function derived(delta: number, z: number, activation: Activation): number {
  if (activation === "relu") return z === 0 ? 0 : delta;
  if (activation === "logistic") return delta * z * (1 - z);
  if (activation === "tanh") return delta * (1 - z ** 2);
  return delta;
}

/** One layer's gradients: (Aᵀδ + αW) / n and δ's column sums / n. */
function layerGradient(input: Matrix, delta: Matrix, coef: Matrix): { coef: Matrix; intercept: number[] } {
  const n = input.length;
  const coefGrad = coef.map((row, k) =>
    row.map((weight, j) => (input.reduce((sum, a, i) => sum + (a[k] ?? 0) * (delta[i]?.[j] ?? 0), 0) + ALPHA * weight) / n),
  );
  return { coef: coefGrad, intercept: columnSums(delta).map((sum) => sum / n) };
}

/** δ for the layer below: δ·Wᵀ, then the hidden activation's derivative at that layer's output. */
const deltaBelow = (delta: Matrix, coef: Matrix, z: Matrix, activation: Activation): Matrix =>
  z.map((row, i) => row.map((value, k) => derived(dot(delta[i] ?? [], coef[k] ?? []), value, activation)));

/** _backprop: the loss with the penalty and the gradient, packed as the weights are. */
export function lossAndGradient(x: Matrix, y: Matrix, network: Network, weights: number[]): { value: number; gradient: number[] } {
  const layers = unpacked(weights, network.sizes);
  const activations = forward(x, layers, network);
  const out = activations.at(-1) ?? [];
  const penalty = layers.coefs.reduce((sum, coef) => sum + dot(coef.flat(), coef.flat()), 0);
  const value = dataLoss(y, out, network.output) + (0.5 * ALPHA * penalty) / x.length;
  const start: Backward = { delta: out.map((row, i) => row.map((p, c) => p - (y[i]?.[c] ?? 0))), grads: { coefs: [], intercepts: [] } };
  const { grads } = layers.coefs.reduceRight<Backward>((step, coef, i) => backStep(step, coef, activations[i] ?? [], i > 0 ? network.hidden : null), start);
  return { value, gradient: packed(grads) };
}

/** The backward pass so far: the delta at the layer reached, and the gradients of the layers above it. */
interface Backward {
  delta: Matrix;
  grads: Layers;
}

/** One layer back: its gradients, and the delta below it unless `hidden` is null at the input. */
function backStep({ delta, grads }: Backward, coef: Matrix, input: Matrix, hidden: Activation | null): Backward {
  const { coef: coefGrad, intercept } = layerGradient(input, delta, coef);
  const below = hidden === null ? delta : deltaBelow(delta, coef, input, hidden);
  return { delta: below, grads: { coefs: [coefGrad, ...grads.coefs], intercepts: [intercept, ...grads.intercepts] } };
}

export interface MlpFit {
  weights: number[];
  loss: number;
  iterations: number;
  converged: boolean;
}

/** The network trained from `start` as scikit-learn's lbfgs solver trains it, within `iterations` (max_iter). */
export function fitMlp(x: Matrix, y: Matrix, network: Network, start: number[], iterations = MAX_ITERATIONS): MlpFit {
  const result = lbfgsb((weights) => lossAndGradient(x, y, network, weights), start, { maxIterations: iterations, gtol: TOLERANCE });
  return { weights: result.x, loss: result.value, iterations: Math.min(result.iterations, iterations), converged: result.converged };
}

// Points pass forward this many at a time, so a prediction holds a bounded slice of every layer.
const PREDICTION_BATCH = 1024;

/** Each batch's output-layer activations through `decode` as soon as they are computed, so one batch's scores are
 *  held at a time; undefined from the first batch `decode` refuses, before the next is computed. */
export function decodedOutputs<T>(points: Matrix, network: Network, weights: number[], decode: (out: Matrix) => T[] | undefined): T[] | undefined {
  const layers = unpacked(weights, network.sizes);
  const starts = Array.from({ length: Math.ceil(points.length / PREDICTION_BATCH) }, (_, b) => b * PREDICTION_BATCH);
  const decoded: T[] = [];
  const refused = starts.some((start) => {
    const batch = decode(forward(points.slice(start, start + PREDICTION_BATCH), layers, network).at(-1) ?? []);
    batch?.forEach((value) => decoded.push(value));
    return batch === undefined;
  });
  return refused ? undefined : decoded;
}
