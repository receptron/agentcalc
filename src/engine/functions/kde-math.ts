/**
 * The rule of KDE, as scipy's `gaussian_kde(data, bw_method=…, weights=…)(x)` computes it in one
 * dimension: the weights normalised to sum to 1, the effective sample size `1 / Σw²`, the bandwidth
 * factor (Scott's `neff^(-1/5)`, Silverman's `(3·neff/4)^(-1/5)`, or a given number), the weighted
 * sample variance `np.cov(aweights=w)`, and the Gaussian kernels scaled by the factor times its square root.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { numpySum } from "./numpy-sum";

export const KDE_BANDWIDTHS = ["scott", "silverman"] as const;
type KdeBandwidthRule = (typeof KDE_BANDWIDTHS)[number];

/** A bandwidth rule's name, or the factor itself. */
export type KdeBandwidth = KdeBandwidthRule | number;

/** A fitted estimate: each kernel is a normal density with standard deviation `scale` about a point. */
export interface KdeModel {
  points: readonly number[];
  weights: readonly number[];
  scale: number;
  factor: number;
}

const FIFTH_ROOT = -1 / 5;
const SILVERMAN_SHARE = 3 / 4;
const INVERSE_ROOT_TWO_PI = (2 * Math.PI) ** -(1 / 2);

/** The bandwidth factor scipy's rule gives for an effective sample size, or the given one; #NUM! for a factor not above 0. */
function bandwidthFactor(bandwidth: KdeBandwidth, effectiveSize: number): number | SpreadsheetError {
  if (bandwidth === "scott") return effectiveSize ** FIFTH_ROOT;
  if (bandwidth === "silverman") return (effectiveSize * SILVERMAN_SHARE) ** FIFTH_ROOT;
  return bandwidth > 0 && Number.isFinite(bandwidth) ? bandwidth : NUM_ERROR;
}

/** The weights normalised to sum to 1 (each 1/n when none are given); a negative weight is #NUM!, weights summing to 0 #DIV/0!. */
export function normalisedWeights(count: number, weights?: readonly number[]): number[] | SpreadsheetError {
  if (!weights) return Array.from({ length: count }, () => 1 / count);
  if (weights.some((weight) => weight < 0)) return NUM_ERROR;
  const total = numpySum(weights);
  return total > 0 ? weights.map((weight) => weight / total) : DIV_ZERO_ERROR;
}

/** numpy's `cov(values, aweights=weights)` with ddof 1: the weighted squared deviations over Σw − Σw²/Σw. */
export function weightedVariance(values: readonly number[], weights: readonly number[]): number {
  const total = numpySum(weights);
  const mean = numpySum(values.map((value, index) => value * (weights[index] ?? 0))) / total;
  const deviations = values.map((value) => value - mean);
  const squares = numpySum(deviations.map((deviation, index) => deviation * (deviation * (weights[index] ?? 0))));
  return squares * (1 / (total - numpySum(weights.map((weight) => weight * weight)) / total));
}

/** The fitted estimate; fewer than two values, or no spread among them, is #DIV/0! as scipy cannot fit it. */
export function fitKde(values: readonly number[], bandwidth: KdeBandwidth, givenWeights?: readonly number[]): KdeModel | SpreadsheetError {
  if (values.length < 2) return DIV_ZERO_ERROR;
  const weights = normalisedWeights(values.length, givenWeights);
  if (!Array.isArray(weights)) return weights;
  const factor = bandwidthFactor(bandwidth, 1 / numpySum(weights.map((weight) => weight * weight)));
  if (typeof factor !== "number") return factor;
  const variance = weightedVariance(values, weights);
  if (!(variance > 0 && Number.isFinite(variance))) return DIV_ZERO_ERROR;
  const scale = Math.sqrt(variance) * factor;
  return { points: values, weights, scale, factor };
}

/**
 * The estimated density at x: each point's weight times its Gaussian kernel, added as scipy's
 * gaussian_kernel_estimate adds them. scipy divides the point and x by the scale before subtracting,
 * which loses the digits points close together share; the difference is taken first here.
 */
export function kdeDensity(model: KdeModel, x: number): number {
  const norm = INVERSE_ROOT_TWO_PI / model.scale;
  return model.points.reduce((sum, point, index) => {
    const residual = (point - x) / model.scale;
    return sum + (model.weights[index] ?? 0) * (Math.exp(-(residual * residual) / 2) * norm);
  }, 0);
}
