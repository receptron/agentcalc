/**
 * A Gaussian identity GLM's candidate design where dividing a column near 1 would round an entry the least-squares
 * fit needs: the column divided by exactNearOneExponent instead, provided that keeps every entry and the column's
 * paired moments with the outcomes (Σx², Σ|xy|) stay below the largest double by pairScale's headroom. GLM fits both
 * designs and answers the candidate only where its residual sum of squares, computed exactly (exactResidualSquares), is
 * the smaller and it answers every cell the near-1 fit answers as a number (keepsFiniteCells). Pure.
 */

import { exactNearOneExponent, nearOneExponent } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";
import { UNIT_EXPONENT, unitsOf } from "./exactRational";

// The largest double's power, less the headroom pairScale keeps for a scaled entry's own products.
const LARGEST_POWER = 1023;
const ENTRY_HEADROOM_POWER = 240;
const MOMENT_LIMIT = 2 ** (LARGEST_POWER - ENTRY_HEADROOM_POWER);

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** Whether every value divided by 2^exponent and multiplied back is itself. */
const keepsEvery = (values: readonly number[], exponent: number): boolean =>
  values.every((value) => timesPowerOfTwo(timesPowerOfTwo(value, -exponent), exponent) === value);

/** The exact exponent of a column fitted against `ys`, as the header says; null where the near-1 one stands. */
export function exactColumnExponent(values: readonly number[], ys: readonly number[]): number | null {
  if (keepsEvery(values, nearOneExponent(values))) return null;
  const exact = exactNearOneExponent(values);
  if (!keepsEvery(values, exact)) return null;
  const scaled = values.map((value) => timesPowerOfTwo(value, -exact));
  const moments = [sum(scaled.map((x) => x * x)), sum(scaled.map((x, row) => Math.abs(x * (ys[row] ?? 0))))];
  return moments.every((moment) => moment * values.length < MOMENT_LIMIT) ? exact : null;
}

/** The exponents of a Gaussian identity design whose near-1 division would round an entry: the exact one where the
 *  header allows it, near 1 elsewhere; null where no column takes an exact one. */
export function exactDesignExponentOf(columns: readonly (readonly number[])[], ys: readonly number[]): ((values: readonly number[]) => number) | null {
  if (columns.every((column) => exactColumnExponent(column, ys) === null)) return null;
  return (values) => exactColumnExponent(values, ys) ?? nearOneExponent(values);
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
