/**
 * How far a GPR fit's log marginal likelihood can sit from its exact value through rounding, to first order, and
 * whether one likelihood is above another by more than that. Cholesky's factor is exact for K + E with
 * |Eᵢⱼ| ≤ γₙ₊₁ √(KᵢᵢKⱼⱼ) (Higham, Accuracy and Stability of Numerical Algorithms, §10.1), and under E the likelihood
 * moves by ½ tr((ααᵀ − K⁻¹) E). The likelihood is taken with the rational quadratic in its log1p form, whose own
 * rounding stays within that bound. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { KernelSettings } from "./gp-kernel-math";
import { gpFit, inverseOf, type GpFit } from "./gp-regression-math";
import type { Matrix } from "./matrix-math";

const HALF = 0.5;

/** A log marginal likelihood and how far rounding can have moved it. */
export interface MeasuredLikelihood {
  value: number;
  rounding: number;
}

/** √Kᵢᵢ as the factor reproduces it: the length of row i of L. */
const rowLengths = (lower: Matrix): number[] => lower.map((row) => Math.sqrt(row.reduce((sum, value) => sum + value * value, 0)));

/** ½ · nε · Σ |αᵢαⱼ − K⁻¹ᵢⱼ| √(KᵢᵢKⱼⱼ), nε standing over γₙ₊₁ for every n ≥ 1. */
export function likelihoodRounding(fit: GpFit): number {
  const inverse = inverseOf(fit.lower);
  const lengths = rowLengths(fit.lower);
  const sum = fit.weights.reduce(
    (total, left, i) =>
      total + fit.weights.reduce((part, right, j) => part + Math.abs(left * right - (inverse[i]?.[j] ?? 0)) * (lengths[i] ?? 0) * (lengths[j] ?? 0), 0),
    0,
  );
  return HALF * fit.weights.length * Number.EPSILON * sum;
}

/** The likelihood at the settings in the log1p form, with its rounding; null where that fit is #NUM!. */
export function measuredLikelihood(settings: KernelSettings, points: Matrix, values: readonly number[]): MeasuredLikelihood | null {
  const fit = gpFit(settings, points, values, "log1p form");
  return isSpreadsheetErrorValue(fit) ? null : { value: fit.logMarginalLikelihood, rounding: likelihoodRounding(fit) };
}

/** The likelihood alone in the log1p form, without the inverse its rounding needs; NaN where that fit is #NUM!. */
export function log1pLikelihood(settings: KernelSettings, points: Matrix, values: readonly number[]): number {
  const fit = gpFit(settings, points, values, "log1p form");
  return isSpreadsheetErrorValue(fit) ? Number.NaN : fit.logMarginalLikelihood;
}

/** Whether a likelihood could still be a gain worth taking over `incumbent`: above it by more than its rounding
 *  alone, which every such gain is. */
export const couldBeTrustworthy = (value: number, incumbent: MeasuredLikelihood | null): boolean =>
  incumbent === null || value - incumbent.value > incumbent.rounding;

/** Whether `candidate` is above `incumbent` by more than both roundings; an incumbent that cannot be measured is
 *  beaten by any candidate that can. */
export const isTrustworthyGain = (candidate: MeasuredLikelihood | null, incumbent: MeasuredLikelihood | null): boolean =>
  candidate !== null && (incumbent === null || candidate.value - incumbent.value > candidate.rounding + incumbent.rounding);
