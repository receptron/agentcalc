/**
 * The simplex's program shifted by powers of two so that each row's, then each column's, then the objective's largest
 * coefficient lies in [1, 2). A shift by a power of two is exact, so it is the same program, read at another scale; a
 * shift that would lose a digit is not made. The answer is shifted back. Pure.
 */

import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";
import type { LinearPrices, LinearProgram, LinearResult, LinearRow } from "./simplex-math";

/** The exponents applied: row i times 2^rows[i], column j times 2^columns[j], the objective times 2^objective. */
export interface ProgramScaling {
  rows: number[];
  columns: number[];
  objective: number;
}

const shift = (value: number, exponent: number): number => (exponent === 0 ? value : timesPowerOfTwo(value, exponent));

const isLossless = (values: readonly number[], exponent: number): boolean => values.every((value) => shift(shift(value, exponent), -exponent) === value);

/** The exponent that brings the largest of `measured` into [1, 2), or 0 when shifting it and `carried` would lose a digit. */
export function unitExponent(measured: readonly number[], carried: readonly number[] = []): number {
  const exponent = 0 - scaleExponent(measured);
  return isLossless([...measured, ...carried], exponent) ? exponent : 0;
}

const rowsShifted = (rows: readonly LinearRow[], exponents: readonly number[]): LinearRow[] =>
  rows.map((row, at) => {
    const exponent = exponents[at] ?? 0;
    const scaled = { op: row.op, coefficients: row.coefficients.map((value) => shift(value, exponent)), rhs: shift(row.rhs, exponent) };
    return row.shiftedSize === undefined ? scaled : { ...scaled, shiftedSize: shift(row.shiftedSize, exponent) };
  });

const columnsShifted = (rows: readonly LinearRow[], exponents: readonly number[]): LinearRow[] =>
  rows.map((row) => ({ ...row, coefficients: row.coefficients.map((value, column) => shift(value, exponents[column] ?? 0)) }));

const columnOf = (rows: readonly LinearRow[], column: number): number[] => rows.map((row) => row.coefficients[column] ?? 0);

/** The exponents for a program: rows first, then columns of the shifted rows, then the shifted objective. */
export function programScaling(program: LinearProgram): ProgramScaling {
  const rows = program.rows.map((row) => unitExponent(row.coefficients, [row.rhs]));
  const shiftedRows = rowsShifted(program.rows, rows);
  const columns = program.objective.map((cost, column) => unitExponent(columnOf(shiftedRows, column), [cost]));
  const objective = unitExponent(program.objective.map((cost, column) => shift(cost, columns[column] ?? 0)));
  return { rows, columns, objective };
}

/** The program with the scaling applied. */
export function scaledProgram(program: LinearProgram, scaling: ProgramScaling): LinearProgram {
  const objective = program.objective.map((cost, column) => shift(shift(cost, scaling.columns[column] ?? 0), scaling.objective));
  return { objective, rows: columnsShifted(rowsShifted(program.rows, scaling.rows), scaling.columns) };
}

/** Prices of the scaled program as prices of the given one: per unit of each row's right side and of each variable. */
const unscaledPrices = (prices: LinearPrices, scaling: ProgramScaling): LinearPrices => ({
  rows: prices.rows.map((price, at) => shift(price, (scaling.rows[at] ?? 0) - scaling.objective)),
  variables: prices.variables.map((price, at) => shift(price, -(scaling.columns[at] ?? 0) - scaling.objective)),
});

/** The scaled program's answer as the given program's: x shifted back, its objective recomputed, the prices shifted back. */
export function unscaledResult(result: LinearResult, program: LinearProgram, scaling: ProgramScaling): LinearResult {
  if (result.kind !== "optimal") return result;
  const x = result.x.map((value, column) => shift(value, scaling.columns[column] ?? 0));
  const value = x.reduce((total, entry, column) => total + entry * (program.objective[column] ?? 0), 0);
  return { kind: "optimal", x, value, ...(result.prices === undefined ? {} : { prices: unscaledPrices(result.prices, scaling) }) };
}

/** A ray of the scaled program as one of the given program: each component shifted back by its column's power. */
export const unscaledRay = (ray: readonly number[], scaling: ProgramScaling): number[] =>
  ray.map((value, column) => shift(value, scaling.columns[column] ?? 0));
