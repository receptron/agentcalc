/**
 * Whether IV2SLS's instruments identify every coefficient, decided from the data read exactly as whole numbers: the
 * instruments Z (exog and the excluded instruments) of full column rank, and ZᵀX (X the exog and endogenous columns) of
 * rank X's width, so the projections Z(ZᵀZ)⁻¹ZᵀX have full column rank. Scaling a column by a power of two changes neither
 * rank. Within the exact work budget only. Pure.
 */

import { columnBits, EXACT_WORK_BUDGET, sumOfProducts, wholeColumn, wordsOf, type WholeColumn } from "./exact-scores-math";
import { exactRank, isEliminationAffordable, isRankAffordable } from "./exact-wald-rank-math";

/** The exogenous columns (the constant's among them), the endogenous columns and the excluded instruments. */
export interface IvDesign {
  exog: readonly (readonly number[])[];
  endog: readonly (readonly number[])[];
  instruments: readonly (readonly number[])[];
}

type Columns = readonly (readonly number[])[];

/** The widest entry's bits among the columns, at least 1. */
export const widestOf = (columns: Columns): number => columns.reduce((bits, column) => Math.max(bits, columnBits(column)), 1);

/** Z, the exogenous columns then the excluded instruments, and X, the exogenous then the endogenous columns. */
export const instrumentsAndRegressors = ({ exog, endog, instruments }: IvDesign): [Columns, Columns] => [
  [...exog, ...instruments],
  [...exog, ...endog],
];

/** Whether ZᵀZ and ZᵀX are within the work budget, one product of a Z entry with a Z or X entry per row and pair, and
 *  both eliminations could be, read from the doubles before any moment is formed: ZᵀZ's diagonal holds the square of Z's
 *  widest entry, ZᵀX's entries may be as narrow as 1 bit. */
export function isIdentificationAffordable({ exog, endog, instruments }: IvDesign): boolean {
  const [z, x] = instrumentsAndRegressors({ exog, endog, instruments });
  const count = z[0]?.length ?? x[0]?.length ?? 0;
  const [zBits, xBits] = [widestOf(z), widestOf(x)];
  const products = count * z.length * (z.length + x.length) * wordsOf(zBits) * wordsOf(Math.max(zBits, xBits));
  const gramBits = 2 * zBits - 1;
  return products <= EXACT_WORK_BUDGET && isEliminationAffordable(z.length, z.length, gramBits) && isEliminationAffordable(z.length, x.length, 1);
}

/** Every left column's whole numbers against every right column's: row i holds leftᵢ's sums with each right column. */
const moments = (left: readonly WholeColumn[], right: readonly WholeColumn[]): bigint[][] =>
  left.map((row) => right.map((column) => sumOfProducts(row.integers, column.integers)));

/** Whether Z has full column rank and ZᵀX rank X's width; null past the work budget. */
export function isExactlyIdentified({ exog, endog, instruments }: IvDesign): boolean | null {
  const design = { exog, endog, instruments };
  if (!isIdentificationAffordable(design)) return null;
  const [z, x] = instrumentsAndRegressors(design);
  const [zWhole, xWhole] = [z.map(wholeColumn), x.map(wholeColumn)];
  const [gram, cross] = [moments(zWhole, zWhole), moments(zWhole, xWhole)];
  if (!isRankAffordable(gram, z.length) || !isRankAffordable(cross, x.length)) return null;
  return exactRank(gram, z.length) === z.length && exactRank(cross, x.length) === x.length;
}
