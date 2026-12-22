/**
 * The simplex's program with every row, and the objective, whose entries are all below the simplex's tolerance
 * scaled up by a power of two to a largest entry near 1. The simplex reads such a row or objective as all zeros, so
 * a feasible row reads as unmeetable and tiny costs never enter; a power of two scales them exactly, and a program
 * with no such row or objective is left as it is. Pure.
 */

import { largestMagnitude, scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import { SIMPLEX_TOLERANCE, type LinearProgram, type LinearRow } from "./simplex-math";

/** The program the simplex solves, and the power of two each row and the objective were scaled by. */
export interface ScaledProgram {
  program: LinearProgram;
  rowExponents: number[];
  objectiveExponent: number;
}

/** The power of two that brings entries all below the simplex's tolerance to a largest near 1; 0 for any others. */
export function upscaleExponent(values: readonly number[]): number {
  const largest = largestMagnitude(values);
  return largest > 0 && largest < SIMPLEX_TOLERANCE ? -scaleExponent(values) : 0;
}

// A shift of 0 leaves the numbers themselves, so a program with nothing to scale reaches the simplex unchanged.
const shiftedBy = (value: number, exponent: number): number => (exponent === 0 ? value : timesPowerOfTwo(value, exponent));
const shifted = (values: readonly number[], exponent: number): number[] => values.map((value) => shiftedBy(value, exponent));

function scaledRow(row: LinearRow): { row: LinearRow; exponent: number } {
  const exponent = upscaleExponent(row.coefficients);
  if (exponent === 0) return { row, exponent };
  return { row: { ...row, coefficients: shifted(row.coefficients, exponent), rhs: shiftedBy(row.rhs, exponent) }, exponent };
}

/** The program with its all-tiny rows and objective scaled up (see the header). */
export function scaledUpProgram(program: LinearProgram): ScaledProgram {
  const rows = program.rows.map(scaledRow);
  const objectiveExponent = upscaleExponent(program.objective);
  return {
    program: { objective: shifted(program.objective, objectiveExponent), rows: rows.map(({ row }) => row) },
    rowExponents: rows.map(({ exponent }) => exponent),
    objectiveExponent,
  };
}

/** A row's price in the given program from the scaled one's: ∂(2^t·f)/∂(2^s·b) is 2^(t−s) times ∂f/∂b. */
export const unscaledPrices = (prices: readonly number[], scaled: ScaledProgram): number[] =>
  prices.map((price, at) => shiftedBy(price, (scaled.rowExponents[at] ?? 0) - scaled.objectiveExponent));
