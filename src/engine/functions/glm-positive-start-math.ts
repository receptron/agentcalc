/**
 * A start for an identity-link GLM without a constant column whose least-squares projection lies on the range's edge:
 * the coefficients whose smallest mean is the largest share of the largest row's terms, the margin GLM's start must
 * clear. With A the design, each column in units of its largest entry, that is the linear program "maximise t over
 * (d, u, t) with every row's mean Aᵢd at least t, every row's terms Σ|Aᵢⱼ|uⱼ at most 1 and u ≥ |d|", solved by
 * LINPROG's simplex; d is then scaled so the largest mean is the one asked for. Where every column's entries share a
 * sign, signedStart is a quick start to try first. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { solveLinearProgram, type LinearOptimum, type LinearProgramSpec, type LinearRows } from "./linear-program-math";
import type { SpreadsheetError } from "../spreadsheet-errors";

/** The linear program solver the start is found with. */
export type ProgramSolver = (spec: LinearProgramSpec) => LinearOptimum | SpreadsheetError;

// The largest share any mean can be of its row's terms; it bounds t, so the program is bounded.
const MOST_SHARE = 1;
// The simplex's dense tableau is allocated before its work budget is checked; past this many cells there is no start.
const MOST_TABLEAU_CELLS = 2 ** 22;

/** The cells of the program's tableau for m rows and n columns, its rows and columns as the simplex lays them out:
 *  every free d split in two, a slack per row, and one row spare for each bound. */
const tableauCells = (m: number, n: number): number => {
  const programRows = 2 * m + 2 * n + 1;
  const programColumns = 3 * n + 1;
  return (programRows + 1) * (programColumns + 2 * programRows + 1);
};

const largestOf = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, value), -Infinity);

/** Each column's largest absolute entry, or 1 for a column of zeros. */
const columnLargest = (design: readonly (readonly number[])[]): number[] => design.map((column) => largestOf(column.map(Math.abs)) || 1);

/** Row `row` of the design in its columns' units. */
const unitRow = (design: readonly (readonly number[])[], largest: readonly number[], row: number): number[] =>
  design.map((column, j) => (column[row] ?? 0) / (largest[j] ?? 1));

/** The program's rows over (d, u, t), each a ≤ row. */
function marginRows(rows: readonly number[][], n: number): LinearRows {
  const zero = Array.from({ length: n }, () => 0);
  const unit = (at: number, sign: number): number[] => zero.map((_, j) => (j === at ? sign : 0));
  const meanAtLeastT = rows.map((row) => [...row.map((entry) => -entry), ...zero, 1]);
  const uBoundsD = zero.flatMap((_, j) => [1, -1].map((sign) => [...unit(j, sign), ...unit(j, -1), 0]));
  const termsAtMostOne = rows.map((row) => [...zero, ...row.map(Math.abs), 0]);
  const coefficients = [...meanAtLeastT, ...uBoundsD, ...termsAtMostOne];
  return { coefficients, rhs: [...meanAtLeastT.map(() => 0), ...uBoundsD.map(() => 0), ...termsAtMostOne.map(() => 1)] };
}

/** The means x·β over the design's rows. */
const meansAt = (design: readonly (readonly number[])[], beta: readonly number[]): number[] =>
  Array.from({ length: design[0]?.length ?? 0 }, (_, row) => design.reduce((total, column, j) => total + (column[row] ?? 0) * (beta[j] ?? 0), 0));

/** d, in the columns' units, scaled so the largest mean is `largestMean` and mapped back to the design's own units;
 *  null where it does not give finite coefficients with every mean positive. */
function mappedBack(
  design: readonly (readonly number[])[],
  rows: readonly number[][],
  largest: readonly number[],
  d: readonly number[],
  largestMean: number,
): number[] | null {
  const shrink = largestMean / largestOf(rows.map((row) => row.reduce((total, entry, j) => total + entry * (d[j] ?? 0), 0)));
  const beta = d.map((value, j) => (value * shrink) / (largest[j] ?? 1));
  return shrink > 0 && beta.every(Number.isFinite) && meansAt(design, beta).every((mean) => mean > 0) ? beta : null;
}

/** A column's sign where its entries share one (zeros aside), else 0. */
const sharedSign = (column: readonly number[]): number => {
  const signs = new Set(column.filter((entry) => entry !== 0).map(Math.sign));
  return signs.size === 1 ? ([...signs][0] ?? 0) : 0;
};

/** The quick start where every column's entries share a sign: each coefficient that sign, in the columns' units, so
 *  every row's mean is its terms; null where a column's signs are mixed. */
export function signedStart(design: readonly (readonly number[])[], largestMean: number): number[] | null {
  const signs = design.map(sharedSign);
  if (signs.some((sign) => sign === 0)) return null;
  const largest = columnLargest(design);
  const rows = Array.from({ length: design[0]?.length ?? 0 }, (_, row) => unitRow(design, largest, row));
  return mappedBack(design, rows, largest, signs, largestMean);
}

/** The largest-margin coefficients, with the largest mean `largestMean`, in the design's own units; null where no
 *  coefficients make every mean positive, they do not map back to finite ones with every mean positive, or the
 *  program's tableau would pass its cap. */
export function positiveStart(design: readonly (readonly number[])[], largestMean: number, solve: ProgramSolver = solveLinearProgram): number[] | null {
  const largest = columnLargest(design);
  const n = largest.length;
  if (tableauCells(design[0]?.length ?? 0, n) > MOST_TABLEAU_CELLS) return null;
  const rows = Array.from({ length: design[0]?.length ?? 0 }, (_, row) => unitRow(design, largest, row));
  const free = { lower: -Infinity, upper: Infinity };
  const bounds = [...largest.map(() => free), ...largest.map(() => ({ lower: 0, upper: Infinity })), { lower: -Infinity, upper: MOST_SHARE }];
  const c = [...largest.map(() => 0), ...largest.map(() => 0), -1];
  const optimum = solve({
    c,
    inequalities: marginRows(rows, n),
    equalities: { coefficients: [], rhs: [] },
    bounds,
    whole: bounds.map(() => false),
  });
  if (isSpreadsheetErrorValue(optimum) || !(-optimum.fun > 0)) return null;
  return mappedBack(design, rows, largest, optimum.x.slice(0, n), largestMean);
}
