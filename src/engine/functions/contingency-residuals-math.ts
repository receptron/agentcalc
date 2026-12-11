/**
 * The cell residuals of a test of independence, as statsmodels' Table (shift_zeros=False) answers them:
 * resid_pearson, (O − E)/√E, and standardized_resids, the adjusted residuals (O − E)/√(E (1 − rᵢ/n)(1 − cⱼ/n)),
 * which are standard normal under independence. Each block spills under its label beside
 * CHISQ.CONTINGENCY's expected counts.
 */

import type { CellValue } from "../types";
import { columnsOf, sum } from "./contingency-math";

/** Pearson's residual of each cell. */
export const pearsonResiduals = (observed: readonly number[][], expected: readonly number[][]): number[][] =>
  observed.map((row, r) => row.map((count, c) => (count - (expected[r]?.[c] ?? 0)) / Math.sqrt(expected[r]?.[c] ?? 0)));

/** The adjusted residual of each cell: Pearson's over √((1 − its row's share)(1 − its column's share)). A
 *  single row or column leaves a share of 1, and 0 / 0 is NaN, as statsmodels'. */
export function adjustedResiduals(observed: readonly number[][], expected: readonly number[][]): number[][] {
  const rowTotals = observed.map(sum);
  const total = sum(rowTotals);
  const columnShares = columnsOf(observed).map((column) => sum(column) / total);
  return pearsonResiduals(observed, expected).map((row, r) =>
    row.map((residual, c) => residual / Math.sqrt((1 - (rowTotals[r] ?? 0) / total) * (1 - (columnShares[c] ?? 0)))),
  );
}

/** Both blocks under their labels, NaN as #DIV/0! and an infinite residual #NUM!. */
export function residualBlocks(observed: readonly number[][], expected: readonly number[][], cell: (value: number) => CellValue): CellValue[][] {
  const block = (label: string, values: number[][]): CellValue[][] => [[label], ...values.map((row) => row.map(cell))];
  return [...block("resid_pearson", pearsonResiduals(observed, expected)), ...block("standardized_resids", adjustedResiduals(observed, expected))];
}
