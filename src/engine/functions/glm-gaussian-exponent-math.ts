/**
 * A Gaussian identity GLM's candidate design where dividing a column near 1 would round an entry the least-squares
 * fit needs: the column divided by exactNearOneExponent instead, where that keeps every entry. GLM fits both designs
 * and answers the candidate only where it fits, its residual sum of squares, computed exactly (exactResidualSquares),
 * is the smaller, its reported deviance is no larger, and it answers every cell the near-1 fit answers as a number
 * (keepsFiniteCells). Pure.
 */

import { exactNearOneExponent, nearOneExponent } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { UNIT_EXPONENT, unitsOf } from "./exactRational";

/** Whether every value divided by 2^exponent and multiplied back is itself. */
const keepsEvery = (values: readonly number[], exponent: number): boolean =>
  values.every((value) => timesPowerOfTwo(timesPowerOfTwo(value, -exponent), exponent) === value);

/** The exact exponent of a column fitted against `ys`, as the header says; null where the near-1 one stands. */
export function exactColumnExponent(values: readonly number[]): number | null {
  if (keepsEvery(values, nearOneExponent(values))) return null;
  const exact = exactNearOneExponent(values);
  return keepsEvery(values, exact) ? exact : null;
}

/** The exponents of a Gaussian identity design whose near-1 division would round an entry: the exact one where the
 *  header allows it, near 1 elsewhere; null where no column takes an exact one. */
export function exactDesignExponentOf(columns: readonly (readonly number[])[]): ((values: readonly number[]) => number) | null {
  if (columns.every((column) => exactColumnExponent(column) === null)) return null;
  return (values) => exactColumnExponent(values) ?? nearOneExponent(values);
}

/** Σ (y − Σⱼ xⱼβⱼ)² over the rows exactly, in units of 2^-(4·UNIT_EXPONENT): each product of two doubles is an integer
 *  in units of 2^-(2·UNIT_EXPONENT), and y one in units of 2^-UNIT_EXPONENT. */
export function exactResidualSquares(columns: readonly (readonly number[])[], ys: readonly number[], coefficients: readonly number[]): bigint {
  const shift = BigInt(UNIT_EXPONENT);
  return ys.reduce((total, y, row) => {
    const fitted = columns.reduce((sum, column, j) => sum + unitsOf(column[row] ?? 0) * unitsOf(coefficients[j] ?? 0), 0n);
    const residual = (unitsOf(y) << shift) - fitted;
    return total + residual * residual;
  }, 0n);
}

const isFiniteNumber = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value);

/** Whether every cell the kept table answers as a finite number the candidate answers as one too. */
export const keepsFiniteCells = (kept: readonly (readonly unknown[])[], candidate: readonly (readonly unknown[])[]): boolean =>
  kept.every((row, at) => row.every((cell, column) => !isFiniteNumber(cell) || isFiniteNumber(candidate[at]?.[column])));

// The summary row whose value is the fit's deviance as reported.
const DEVIANCE_LABEL = "Deviance";

/** The table's reported deviance; NaN without one. */
export const reportedDeviance = (table: readonly (readonly unknown[])[]): number => {
  const value = table.find((row) => row[0] === DEVIANCE_LABEL)?.[1];
  return typeof value === "number" ? value : Number.NaN;
};
