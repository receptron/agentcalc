/**
 * Whether a point meets a linear program as it was stated, each row judged in its own terms: how far its exact sum
 * passes its right side, against `tolerance` times its right side and its products, each value counted as at least 1
 * as the simplex's own test counts its right sides, so rounding around 0 is not judged against itself. No other
 * row's size enters, so a large right side elsewhere cannot excuse a missed row. Each bound is judged as the row
 * x ≤ upper or −x ≤ −lower. The miss and the allowance are both worked exactly and compared by the sign of their
 * difference, so nothing overflows, underflows or rounds on either side. Pure.
 */

import { productPieces, scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import type { LinearRows, VariableBound } from "./linear-program-math";

/** The rows and bounds of a program as stated. */
export interface StatedProgram {
  inequalities: LinearRows;
  equalities: LinearRows;
  bounds: VariableBound[];
}

const productsOf = (coefficients: readonly number[], values: readonly number[]): Piece[] =>
  coefficients.flatMap((coefficient, at) => {
    const value = values[at] ?? 0;
    return coefficient === 0 || value === 0 ? [] : productPieces(scaledOf(coefficient), scaledOf(value));
  });

const signOf = (pieces: readonly Piece[]): number => Math.sign(scaledSum(pieces).mantissa);

const negated = ([value, power]: Piece): Piece => [-value, power];

/** `tolerance` times the row's size |b| + Σ|aⱼ|·max(1, |xⱼ|), exactly, as pieces. */
function allowanceOf(coefficients: readonly number[], rhs: number, x: readonly number[], tolerance: number): Piece[] {
  const floored = x.map((value) => Math.max(1, Math.abs(value)));
  const size: Piece[] = [...productsOf(coefficients.map(Math.abs), floored), [Math.abs(rhs), 0]];
  return size.filter(([value]) => value !== 0).flatMap(([value, power]) => productPieces(scaledOf(value, power), scaledOf(tolerance)));
}

// A double's rounding unit, and the share of the allowance a plain sum's miss and rounding must stay inside to decide.
const UNIT_ROUNDOFF = 2 ** -53;
const PLAIN_SHARE = 0.5;

/** Whether the plain double sum proves the row met: its miss and a bound on its rounding lie well inside the allowance.
 *  False only means the exact comparison must decide. */
export function isPlainlyMet(coefficients: readonly number[], rhs: number, x: readonly number[], equality: boolean, tolerance: number): boolean {
  const products = coefficients.map((coefficient, at) => coefficient * (x[at] ?? 0));
  const excess = products.reduce((total, product) => total + product, -rhs);
  const magnitude = products.reduce((total, product) => total + Math.abs(product), Math.abs(rhs));
  const size = coefficients.reduce((total, coefficient, at) => total + Math.abs(coefficient) * Math.max(1, Math.abs(x[at] ?? 0)), Math.abs(rhs));
  const terms = coefficients.length + 1;
  const rounding = 2 * (terms + 1) * UNIT_ROUNDOFF * magnitude + terms * Number.MIN_VALUE;
  const reach = (equality ? Math.abs(excess) : excess) + rounding;
  return Number.isFinite(reach) && Number.isFinite(size) && reach <= PLAIN_SHARE * tolerance * size;
}

/** Whether the row's miss, worked exactly, is within its allowance, worked exactly: the sign of their difference. */
export function meetsExactly(coefficients: readonly number[], rhs: number, x: readonly number[], equality: boolean, tolerance: number): boolean {
  const excess: Piece[] = [...productsOf(coefficients, x), [-rhs, 0]];
  const allowance = allowanceOf(coefficients, rhs, x, tolerance);
  const notAbove = signOf([...excess, ...allowance.map(negated)]) <= 0;
  return equality ? notAbove && signOf([...excess, ...allowance]) >= 0 : notAbove;
}

/** Whether x keeps a·x ≤ b (or = b) within `tolerance` of the row's own size, the plain pass first and `exact` only where
 *  it cannot decide. An inequality whose right side is +∞ is always met. */
export function meetsStatedRow(
  coefficients: readonly number[],
  rhs: number,
  x: readonly number[],
  equality: boolean,
  tolerance: number,
  exact: typeof meetsExactly = meetsExactly,
): boolean {
  if (!equality && rhs === Infinity) return true;
  if (![...coefficients, rhs].every(Number.isFinite)) return false;
  return isPlainlyMet(coefficients, rhs, x, equality, tolerance) || exact(coefficients, rhs, x, equality, tolerance);
}

/** Whether a value meets its bounds, each judged as a row in its own terms. */
export const meetsStatedBound = (bound: VariableBound, value: number, tolerance: number): boolean =>
  meetsStatedRow([1], bound.upper, [value], false, tolerance) && meetsStatedRow([-1], -bound.lower, [value], false, tolerance);

/** Whether x meets every inequality, equality and bound of the program, each in its own terms. */
export function meetsStatedProgram(program: StatedProgram, x: readonly number[], tolerance: number): boolean {
  const rowsMet = (rows: LinearRows, equality: boolean): boolean =>
    rows.coefficients.every((coefficients, at) => meetsStatedRow(coefficients, rows.rhs[at] ?? 0, x, equality, tolerance));
  return (
    x.every(Number.isFinite) &&
    rowsMet(program.inequalities, false) &&
    rowsMet(program.equalities, true) &&
    program.bounds.every((bound, at) => meetsStatedBound(bound, x[at] ?? 0, tolerance))
  );
}
