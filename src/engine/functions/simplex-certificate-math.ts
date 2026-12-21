/**
 * Whether a point or a ray satisfies a linear program as it is stated, each row's sum worked exactly. A point may miss a
 * row by no more than half a unit in the last place of each of its products, the most rounding each product once can
 * move it, and of the terms its bounds moved to the right side; a ray may miss no row at all, and must gain exactly.
 * Pure.
 */

import { productPieces, scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import type { LinearRow } from "./simplex-math";

// Half a unit in the last place of a double is 2^-53 of its size.
const HALF_UNIT_POWER = -53;

const negated = ([value, power]: Piece): Piece => [-value, power];
const halfUnitOf = ([value, power]: Piece): Piece => [value, power + HALF_UNIT_POWER];
const signOf = (pieces: readonly Piece[]): number => Math.sign(scaledSum(pieces).mantissa);

/** Each nonzero coefficient · value as exact pieces. */
const productsOf = (coefficients: readonly number[], values: readonly number[]): Piece[] =>
  coefficients.flatMap((coefficient, at) => {
    const value = values[at] ?? 0;
    return coefficient === 0 || value === 0 ? [] : productPieces(scaledOf(coefficient), scaledOf(value));
  });

/** The pieces of half a unit in the last place of each product and of the terms shifted to the right side. */
const allowanceOf = (row: LinearRow, values: readonly number[]): Piece[] =>
  [...productsOf(row.coefficients.map(Math.abs), values.map(Math.abs)), [row.shiftedSize ?? 0, 0] satisfies Piece].map(halfUnitOf);

/** Whether the row's exact sum less its right side keeps the row's comparison, within `allowance`. */
function keeps(row: LinearRow, values: readonly number[], rhs: number, allowance: readonly Piece[]): boolean {
  if (![...row.coefficients, ...values, rhs].every(Number.isFinite)) return false;
  const residual: Piece[] = [...productsOf(row.coefficients, values), [-rhs, 0]];
  const notAbove = signOf([...residual, ...allowance.map(negated)]) <= 0;
  const notBelow = signOf([...residual, ...allowance]) >= 0;
  if (row.op === "<=") return notAbove;
  if (row.op === ">=") return notBelow;
  return notAbove && notBelow;
}

/** Whether x, taken as exact, meets the row. A right side no finite point can pass is always met. */
export function satisfiesRow(row: LinearRow, x: readonly number[]): boolean {
  if ((row.op === "<=" && row.rhs === Infinity) || (row.op === ">=" && row.rhs === -Infinity)) return true;
  return keeps(row, x, row.rhs, allowanceOf(row, x));
}

/** Whether x is a point of the program as stated: no value below 0, and every row met. */
export const isCertifiedPoint = (rows: readonly LinearRow[], x: readonly number[]): boolean =>
  x.every((value) => value >= 0) && rows.every((row) => satisfiesRow(row, x));

/** Whether `direction` is a ray of the program as stated: finite, no component below 0 and one above, keeping every row
 *  exactly, and gaining exactly. */
export function isCertifiedRay(rows: readonly LinearRow[], objective: readonly number[], direction: readonly number[]): boolean {
  if (!direction.every((value) => Number.isFinite(value) && value >= 0) || !direction.some((value) => value > 0)) return false;
  if (!objective.every(Number.isFinite)) return false;
  return rows.every((row) => keeps(row, direction, 0, [])) && signOf(productsOf(objective, direction)) > 0;
}
