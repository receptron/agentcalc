/**
 * IV2SLS's exact scores, linearmodels' x̂ᵢeᵢ over X̂ᵀX̂ with e the structural residuals y − Xβ̂, so a score the fit makes
 * 0 stays 0 however the projections and residuals round. With Z and X read as whole numbers, H = Z·adj(ZᵀZ)·ZᵀX is
 * det(ZᵀZ) times the projections X̂ and, as X̂ᵀX = X̂ᵀX̂, β̂ = det(ZᵀZ)·(HᵀH)⁻¹Hᵀy: the residuals' numerators over
 * det(HᵀH) are det(HᵀH)·y − det(ZᵀZ)·X·adj(HᵀH)·Hᵀy, and each score is det(ZᵀZ)·(HᵀH)⁻¹Hᵢeᵢ, so the factors carry
 * det(ZᵀZ). Pure.
 */

import { bitLength } from "./dyadic-sum-math";
import {
  columnBits,
  exactDesign,
  isExactWorkAffordable,
  sumOfProducts,
  wholeColumn,
  type ExactDesign,
  type ExactScoreInputs,
  type WholeColumn,
} from "./exact-scores-math";

/** y, the exogenous columns (the constant's among them), the endogenous columns and the excluded instruments. */
export interface IvColumns {
  ys: readonly number[];
  exog: readonly (readonly number[])[];
  endog: readonly (readonly number[])[];
  instruments: readonly (readonly number[])[];
}

const widestOf = (columns: readonly (readonly number[])[]): number => columns.reduce((bits, column) => Math.max(bits, columnBits(column)), 1);

/** Whether both stages are within the work budget: ZᵀZ reduced, then H's Gram and the refit, H's entries as wide as
 *  Z's times adj(ZᵀZ)'s times ZᵀX's, and the factors carrying det(ZᵀZ) besides. */
function isAffordable({ ys, exog, endog, instruments }: IvColumns, sumRows: number): boolean {
  const [z, x] = [
    [...exog, ...instruments],
    [...exog, ...endog],
  ];
  const [zBits, xBits, count] = [widestOf(z), widestOf(x), ys.length];
  const sumBits = bitLength(BigInt(count + 1));
  const firstStage = { size: z.length, count, widest: zBits, weightBits: 0, factorBits: xBits, refitted: false };
  const determinantBits = z.length * (2 * zBits + sumBits);
  const projectionBits = determinantBits + zBits + xBits + sumBits + bitLength(BigInt(z.length));
  const factorBits = columnBits(ys) + determinantBits + xBits;
  const secondStage = { size: x.length, count, widest: projectionBits, weightBits: 0, factorBits, refitted: true };
  return isExactWorkAffordable(firstStage, sumRows) && isExactWorkAffordable(secondStage, sumRows);
}

/** Σⱼ columnsⱼ·weightsⱼ, row by row. */
const combined = (columns: readonly WholeColumn[], weights: readonly bigint[], count: number): bigint[] =>
  Array.from({ length: count }, (_, i) => columns.reduce((sum, column, j) => sum + (column.integers[i] ?? 0n) * (weights[j] ?? 0n), 0n));

/** Each column of X projected on Z's columns, times det(ZᵀZ): Z·adj(ZᵀZ)·Zᵀx at x's power. */
function scaledProjections(z: readonly WholeColumn[], x: readonly WholeColumn[], adjugate: readonly bigint[][], count: number): WholeColumn[] {
  return x.map((column) => {
    const moments = z.map((left) => sumOfProducts(left.integers, column.integers));
    return {
      integers: combined(
        z,
        adjugate.map((row) => sumOfProducts(row, moments)),
        count,
      ),
      power: column.power,
    };
  });
}

/** The exact scores' inputs: null past the work budget for `sumRows` rows of sums, or where ZᵀZ or HᵀH is singular. */
export function ivInputs(data: IvColumns, sumRows: number): ExactScoreInputs | null {
  if (!isAffordable(data, sumRows)) return null;
  const z = [...data.exog, ...data.instruments].map(wholeColumn);
  const x = [...data.exog, ...data.endog].map(wholeColumn);
  const instruments = exactDesign(z);
  if (instruments === null) return null;
  const count = data.ys.length;
  const projections = scaledProjections(z, x, instruments.adjugate, count);
  const exact = exactDesign(projections);
  if (exact === null) return null;
  return { exact, ...structuralFit(exact, x, wholeColumn(data.ys), instruments.determinant) };
}

/** The structural residuals' factors, d times each residual's numerator over det(HᵀH), and β = d·adj(HᵀH)·Hᵀy over
 *  det(HᵀH) at y's power less each column's, d = det(ZᵀZ). */
function structuralFit(exact: ExactDesign, x: readonly WholeColumn[], y: WholeColumn, d: bigint): Pick<ExactScoreInputs, "factors" | "coefficients"> {
  const moments = exact.columns.map((column) => sumOfProducts(column.integers, y.integers));
  const solution = exact.adjugate.map((row) => sumOfProducts(row, moments));
  const fitted = combined(x, solution, y.integers.length);
  const integers = y.integers.map((value, i) => d * (exact.determinant * value - d * (fitted[i] ?? 0n)));
  const coefficients = {
    integers: solution.map((value) => d * value),
    powers: exact.columns.map((column) => y.power - column.power),
    denominator: exact.determinant,
  };
  return { factors: { integers, power: y.power, denominator: exact.determinant }, coefficients };
}
