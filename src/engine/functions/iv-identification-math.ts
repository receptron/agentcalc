/**
 * Whether IV2SLS's instruments identify every coefficient, decided from the data read exactly as whole numbers: the
 * instruments Z (exog and the excluded instruments) of full column rank, and ZᵀX (X the exog and endogenous columns) of
 * rank X's width, so the projections Z(ZᵀZ)⁻¹ZᵀX have full column rank. Scaling a column by a power of two changes neither
 * rank. Within the exact work budget only. Pure.
 */

import { columnBits, EXACT_WORK_BUDGET, sumOfProducts, wholeColumn, wordsOf, type WholeColumn } from "./exact-scores-math";
import { exactRank, isRankAffordable } from "./exact-wald-rank-math";

/** The exogenous columns (the constant's among them), the endogenous columns and the excluded instruments. */
export interface IvDesign {
  exog: readonly (readonly number[])[];
  endog: readonly (readonly number[])[];
  instruments: readonly (readonly number[])[];
}

const widestOf = (columns: readonly (readonly number[])[]): number => columns.reduce((bits, column) => Math.max(bits, columnBits(column)), 1);

/** Whether ZᵀZ and ZᵀX are within the work budget: one product of a Z entry with a Z or X entry per row and pair. */
function areMomentsAffordable(z: readonly (readonly number[])[], x: readonly (readonly number[])[]): boolean {
  const count = z[0]?.length ?? x[0]?.length ?? 0;
  const zWords = wordsOf(widestOf(z));
  const otherWords = wordsOf(Math.max(widestOf(z), widestOf(x)));
  return count * z.length * (z.length + x.length) * zWords * otherWords <= EXACT_WORK_BUDGET;
}

/** Every left column's whole numbers against every right column's: row i holds leftᵢ's sums with each right column. */
const moments = (left: readonly WholeColumn[], right: readonly WholeColumn[]): bigint[][] =>
  left.map((row) => right.map((column) => sumOfProducts(row.integers, column.integers)));

/** Whether Z has full column rank and ZᵀX rank X's width; null past the work budget. */
export function isExactlyIdentified({ exog, endog, instruments }: IvDesign): boolean | null {
  const [z, x] = [
    [...exog, ...instruments],
    [...exog, ...endog],
  ];
  if (!areMomentsAffordable(z, x)) return null;
  const [zWhole, xWhole] = [z.map(wholeColumn), x.map(wholeColumn)];
  const [gram, cross] = [moments(zWhole, zWhole), moments(zWhole, xWhole)];
  if (!isRankAffordable(gram, z.length) || !isRankAffordable(cross, x.length)) return null;
  return exactRank(gram, z.length) === z.length && exactRank(cross, x.length) === x.length;
}
