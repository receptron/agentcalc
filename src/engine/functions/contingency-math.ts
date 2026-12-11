/**
 * CHISQ.CONTINGENCY's and CRAMERS.V's rules: Pearson's chi-square test of independence on a table
 * of counts, as scipy.stats.chi2_contingency answers it, and Cramér's V from its statistic, as
 * scipy.stats.contingency.association(method="cramer").
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import { divergenceTerm, type DivergenceTerm } from "./power-divergence-math";
import { withinUnitInterval } from "./unitInterval";

// scipy moves each count towards its expectation by at most this much (Yates' correction).
const YATES_STEP = 0.5;
const SUMMARY_LABELS = ["statistic", "pvalue", "dof"];
const EXPECTED_LABEL = "expected_freq";
const LABEL_AND_VALUE = 2;
const PEARSON = divergenceTerm("pearson");

export interface Contingency {
  statistic: number;
  pvalue: number;
  dof: number;
  expected: number[][];
}

export const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

export const columnsOf = (observed: readonly number[][]): number[][] => (observed[0] ?? []).map((_, column) => observed.map((row) => row[column] ?? 0));

/** Each row total times each column total over the grand total: the counts independence expects. */
function expectedTable(observed: readonly number[][]): number[][] {
  const rowTotals = observed.map(sum);
  const columnTotals = columnsOf(observed).map(sum);
  const total = sum(rowTotals);
  return rowTotals.map((rowTotal) => columnTotals.map((columnTotal) => rowTotal * (columnTotal / total)));
}

/** Yates' correction, as scipy applies it: each count moves towards its expectation by half, or by
 *  the whole gap when that is smaller. */
const yatesCorrected = (observed: readonly number[][], expected: readonly number[][]): number[][] =>
  observed.map((row, r) =>
    row.map((count, c) => {
      const gap = (expected[r]?.[c] ?? 0) - count;
      return count + Math.sign(gap) * Math.min(YATES_STEP, Math.abs(gap));
    }),
  );

/** Yates' correction applies only to a table with one degree of freedom, a 2×2. */
const yatesApplies = (correction: boolean, dof: number): boolean => correction && dof === 1;

const nonzeroCount = (line: readonly number[]): number => line.filter((count) => count !== 0).length;

/** Each line across the longer side holds one nonzero count, and no line is empty: each category there
 *  falls in a single category of the shorter side. χ²/n = Σ O²/(R·C) − 1 then equals min(r, c) − 1
 *  exactly (O/C ≤ 1 bounds it, with equality only here), so Cramér's V is exactly 1. */
export function isPerfectAssociation(observed: readonly number[][]): boolean {
  const columns = columnsOf(observed);
  const [across, along] = observed.length <= columns.length ? [columns, observed] : [observed, columns];
  const onePerLine = across.length > 0 && across.every((line) => nonzeroCount(line) === 1);
  return onePerLine && along.every((line) => nonzeroCount(line) > 0);
}

/** The divergence's terms summed over every cell: Σ (observed − expected)² / expected for Pearson's. */
const divergenceStatistic = (observed: readonly number[][], expected: readonly number[][], term: DivergenceTerm): number =>
  sum(observed.flatMap((row, r) => row.map((count, c) => term(count, expected[r]?.[c] ?? 0))));

/** The test of a table of counts, not negative. A total past the largest number is #NUM!; an expected
 *  count of 0 (a row or column of zeros), where scipy raises, is #DIV/0! as CHISQ.TEST answers one.
 *  A statistic past the largest number, or infinite (a zero count under a λ of −1), is #NUM! too, and one
 *  scipy answers NaN (a zero count under another negative λ) #DIV/0!.
 *  With one degree of freedom, `correction` applies Yates'; with none, the statistic is 0 and p 1. The
 *  statistic is Pearson's unless `term` picks another of scipy's power divergences (power-divergence-math.ts). */
export function chiSquareContingency(observed: readonly number[][], correction: boolean, term = PEARSON): Contingency | SpreadsheetError {
  const expected = expectedTable(observed);
  const cells = expected.flat();
  if (!Number.isFinite(sum(observed.map(sum)))) return NUM_ERROR;
  if (cells.some((cell) => !(cell > 0))) return DIV_ZERO_ERROR;
  const dof = (observed.length - 1) * ((observed[0]?.length ?? 1) - 1);
  if (dof === 0) return { statistic: 0, pvalue: 1, dof, expected };
  const statistic = divergenceStatistic(yatesApplies(correction, dof) ? yatesCorrected(observed, expected) : observed, expected, term);
  if (Number.isNaN(statistic)) return DIV_ZERO_ERROR;
  return !Number.isFinite(statistic) ? NUM_ERROR : { statistic, pvalue: chiSquareUpper(statistic, dof), dof, expected };
}

/** scipy's four results as label and value rows, then the expected table under its label and any
 *  `more` rows, every row padded with blanks to the widest. */
export function contingencySummary({ statistic, pvalue, dof, expected }: Contingency, more: readonly CellValue[][] = []): CellValue[][] {
  const width = Math.max(LABEL_AND_VALUE, expected[0]?.length ?? 0);
  const padded = (row: CellValue[]): CellValue[] => [...row, ...Array.from({ length: width - row.length }, () => "")];
  const values = [statistic, pvalue, dof];
  return [...SUMMARY_LABELS.map((label, at) => padded([label, values[at] ?? 0])), padded([EXPECTED_LABEL]), ...expected.map(padded), ...more.map(padded)];
}

/** Cramér's V: √(χ² / (n · min(r − 1, c − 1))). A single row or column, where scipy answers NaN, is
 *  #DIV/0!. A perfect association is exactly 1, where the rounded expected counts carry scipy's answer
 *  to either side of it; uncorrected, as Yates' correction lowers the statistic. Any other share is
 *  below 1, and kept there should rounding carry it past. */
export function cramersV(observed: readonly number[][], correction: boolean): number | SpreadsheetError {
  const test = chiSquareContingency(observed, correction);
  if (isSpreadsheetErrorValue(test)) return test;
  const smallerSide = Math.min(observed.length, observed[0]?.length ?? 1) - 1;
  if (smallerSide === 0) return DIV_ZERO_ERROR;
  if (!yatesApplies(correction, test.dof) && isPerfectAssociation(observed)) return 1;
  return Math.sqrt(withinUnitInterval(test.statistic / sum(observed.map(sum)) / smallerSide));
}
