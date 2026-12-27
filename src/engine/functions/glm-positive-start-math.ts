/**
 * A start for an identity-link GLM without a constant column whose least-squares projection lies on the range's edge:
 * the coefficients whose smallest mean is the largest share of the largest row's terms, the margin GLM's start must
 * clear. With A the design, each column in units of its largest entry, each column with entries of one sign turned to
 * that sign and each column of mixed signs split into its two signs, that is the linear program "maximise t over
 * (v, t) ≥ 0 with every row's mean Bᵢv at least t and every row's terms |Bᵢ|v at most 1", solved by the simplex
 * over a working set of rows that grows by the rows the last solution misses most; d is then scaled so the largest
 * mean is the one asked for. Where every column's entries share a sign, signedStart is a quick start to try first. Pure.
 */

import { LINEAR_WORK_BUDGET } from "./linear-program-math";
import { solveLinear, type LinearProgram, type LinearResult, type LinearRow } from "./simplex-math";

/** The simplex the start is found with, stopped when `stopped` says so. Its point is taken as it is: the start is
 *  judged over the whole design, not by how closely the point meets the program's rows. */
export type ProgramSolver = (program: LinearProgram, stopped: () => boolean) => LinearResult;

// The simplex's dense tableau is allocated before its work budget is checked; no program it is given passes this.
const MOST_TABLEAU_CELLS = 2 ** 22;
// Programs a start may solve, and the rows of each kind the working set takes from each solution's misses.
const MOST_SOLVES = 16;
const ROWS_PER_MISS = 32;
// The objective counts t in units of GLM's start margin, √ε of the terms: a gain the margin needs can be below the
// simplex's tolerance in t's own units.
const MARGIN_SCALE = 1 / Math.sqrt(Number.EPSILON);

/** One of the program's variables: a column of the design, turned to one sign. */
interface Orientation {
  column: number;
  sign: number;
}

const largestOf = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, value), -Infinity);

/** Each column's largest absolute entry, or 1 for a column of zeros. */
const columnLargest = (design: readonly (readonly number[])[]): number[] => design.map((column) => largestOf(column.map(Math.abs)) || 1);

/** Row `row` of the design in its columns' units. */
const unitRow = (design: readonly (readonly number[])[], largest: readonly number[], row: number): number[] =>
  design.map((column, j) => (column[row] ?? 0) / (largest[j] ?? 1));

/** A column's sign where its entries share one (zeros aside), else 0. */
const sharedSign = (column: readonly number[]): number => {
  const signs = new Set(column.filter((entry) => entry !== 0).map(Math.sign));
  return signs.size === 1 ? ([...signs][0] ?? 0) : 0;
};

/** The program's variables: a column of one sign turned to it (turning it against its sign lowers every mean at the
 *  same terms), a column of mixed signs as both signs, a column of zeros as none. */
function orientationsOf(design: readonly (readonly number[])[]): Orientation[] {
  return design.flatMap((column, j) => {
    if (column.every((entry) => entry === 0)) return [];
    const sign = sharedSign(column);
    return sign === 0 ? [-1, 1].map((both) => ({ column: j, sign: both })) : [{ column: j, sign }];
  });
}

/** Row `row`'s oriented entries Bᵢ. */
const orientedRow = (rows: readonly number[][], orientations: readonly Orientation[], row: number): number[] =>
  orientations.map(({ column, sign }) => sign * (rows[row]?.[column] ?? 0));

/** The cells of the simplex's tableau for `programRows` ≤ rows over `variables` columns, each starting at 0. */
const tableauCells = (programRows: number, variables: number): number => (programRows + 1) * (variables + 2 * programRows + 1);

/** The program over the working set's rows, maximising t over (v, t) ≥ 0: every mean at least t, every row's terms
 *  at most 1. */
function programOver(oriented: readonly number[][], working: readonly number[]): LinearProgram {
  const width = oriented[0]?.length ?? 0;
  const atMost = (coefficients: number[], rhs: number): LinearRow => ({ coefficients, op: "<=", rhs });
  const meanAtLeastT = working.map((row) => atMost([...(oriented[row] ?? []).map((entry) => -entry), 1], 0));
  const termsAtMostOne = working.map((row) => atMost([...(oriented[row] ?? []).map(Math.abs), 0], 1));
  return { objective: [...Array.from({ length: width }, () => 0), MARGIN_SCALE], rows: [...meanAtLeastT, ...termsAtMostOne] };
}

const dotOf = (row: readonly number[], v: readonly number[]): number => row.reduce((total, entry, k) => total + entry * (v[k] ?? 0), 0);

/** Every row's mean and terms at v, over the whole design. */
const meansAndTerms = (oriented: readonly number[][], v: readonly number[]): { means: number[]; terms: number[] } => ({
  means: oriented.map((row) => dotOf(row, v)),
  terms: oriented.map((row) => dotOf(row.map(Math.abs), v)),
});

/** The smallest mean's share of the largest terms at v: the margin v keeps over the whole design. */
function shareOf(oriented: readonly number[][], v: readonly number[]): number {
  const { means, terms } = meansAndTerms(oriented, v);
  const most = largestOf(terms);
  return most > 0 ? -largestOf(means.map((mean) => -mean)) / most : 0;
}

const smallestOf = (values: readonly number[]): number => values.reduce((smallest, value) => Math.min(smallest, value), Infinity);

/** The rows outside the working set that v misses: those whose mean is below the working set's smallest, or whose
 *  terms are above its largest, the worst of each first. With none, v is the whole program's optimum. */
function missedRows(oriented: readonly number[][], v: readonly number[], working: readonly number[]): number[] {
  const { means, terms } = meansAndTerms(oriented, v);
  const inWorking = new Set(working);
  const [floor, ceiling] = [smallestOf(working.map((row) => means[row] ?? 0)), largestOf(working.map((row) => terms[row] ?? 0))];
  const outside = oriented.map((_, row) => row).filter((row) => !inWorking.has(row));
  const worst = (values: readonly number[], sign: number, missed: (value: number) => boolean): number[] =>
    outside
      .filter((row) => missed(values[row] ?? 0))
      .sort((a, b) => sign * ((values[a] ?? 0) - (values[b] ?? 0)) || a - b)
      .slice(0, ROWS_PER_MISS);
  return [...new Set([...worst(means, 1, (mean) => mean < floor), ...worst(terms, -1, (term) => term > ceiling)])];
}

/** A start's search state: the working set's rows, the best point so far and its margin, and the work spent. */
interface Search {
  working: number[];
  best: number[];
  share: number;
  spent: { steps: number };
}

/** The working set's program solved, each pivot counted as its tableau's cells against one budget for every solve;
 *  null where it fails, would pass the tableau's cap, or the budget is spent. */
function solveOver(oriented: readonly number[][], search: Search, solve: ProgramSolver): number[] | null {
  const cells = tableauCells(2 * search.working.length, (oriented[0]?.length ?? 0) + 1);
  if (cells > MOST_TABLEAU_CELLS) return null;
  const result = solve(programOver(oriented, search.working), () => (search.spent.steps += cells) > LINEAR_WORK_BUDGET);
  return result.kind === "optimal" && (result.x.at(-1) ?? 0) > 0 ? result.x.slice(0, -1) : null;
}

/** The working set's solutions until one keeps its margin over every row, the solves run out, or a solve fails,
 *  keeping the point with the largest margin over the whole design. */
function searchFrom(oriented: readonly number[][], search: Search, solve: ProgramSolver, remaining: number): Search {
  const v = remaining > 0 ? solveOver(oriented, search, solve) : null;
  if (v === null) return search;
  const share = shareOf(oriented, v);
  const kept = share > search.share ? { ...search, best: v, share } : search;
  const missed = missedRows(oriented, v, search.working);
  return missed.length === 0 ? kept : searchFrom(oriented, { ...kept, working: [...search.working, ...missed] }, solve, remaining - 1);
}

/** The largest-margin point over the whole design from a first working set, or null where none has a positive margin. */
function largestMargin(oriented: readonly number[][], first: readonly number[], solve: ProgramSolver): number[] | null {
  const found = searchFrom(oriented, { working: [...first], best: [], share: 0, spent: { steps: 0 } }, solve, MOST_SOLVES);
  return found.share > 0 ? found.best : null;
}

/** v with each one-signed column's variable raised as far as the largest terms allow: that lowers no mean and raises
 *  no largest terms, so the margin holds, and a column the margin did not need keeps a share that maps back. */
function raisedOneSigned(oriented: readonly number[][], orientations: readonly Orientation[], v: readonly number[]): number[] {
  const oneSigned = (column: number): boolean => orientations.filter((other) => other.column === column).length === 1;
  return orientations.reduce(
    (raised, { column }, k) => {
      if (!oneSigned(column)) return raised;
      const terms = oriented.map((row) => dotOf(row.map(Math.abs), raised));
      const most = largestOf(terms);
      const room = smallestOf(oriented.map((row, i) => ((row[k] ?? 0) === 0 ? Infinity : (most - (terms[i] ?? 0)) / Math.abs(row[k] ?? 0))));
      return Number.isFinite(room) && room > 0 ? raised.map((value, at) => (at === k ? value + room : value)) : raised;
    },
    [...v],
  );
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

/** The quick start where every column's entries share a sign: each coefficient that sign, in the columns' units, so
 *  every row's mean is its terms; null where a column's signs are mixed. */
export function signedStart(design: readonly (readonly number[])[], largestMean: number): number[] | null {
  const signs = design.map(sharedSign);
  if (signs.some((sign) => sign === 0)) return null;
  const largest = columnLargest(design);
  const rows = Array.from({ length: design[0]?.length ?? 0 }, (_, row) => unitRow(design, largest, row));
  return mappedBack(design, rows, largest, signs, largestMean);
}

/** d from v: each column's variables, each with its sign. */
const coefficientsOf = (design: readonly (readonly number[])[], orientations: readonly Orientation[], v: readonly number[]): number[] =>
  design.map((_, j) => orientations.reduce((total, { column, sign }, k) => total + (column === j ? sign * (v[k] ?? 0) : 0), 0));

/** The first working set: every row where the whole program fits the tableau's cap, else the rows the point with
 *  every variable 1 misses most. */
function firstWorking(oriented: readonly number[][]): number[] {
  const everyRow = oriented.map((_, row) => row);
  if (tableauCells(2 * oriented.length, (oriented[0]?.length ?? 0) + 1) <= MOST_TABLEAU_CELLS) return everyRow;
  return missedRows(
    oriented,
    (oriented[0] ?? []).map(() => 1),
    [],
  );
}

/** The largest-margin coefficients, with the largest mean `largestMean`, in the design's own units; null where no
 *  coefficients make every mean positive, they do not map back to finite ones with every mean positive, or the
 *  working set's programs find none before their solves or work run out. */
export function positiveStart(design: readonly (readonly number[])[], largestMean: number, solve: ProgramSolver = solveLinear): number[] | null {
  const largest = columnLargest(design);
  const rows = Array.from({ length: design[0]?.length ?? 0 }, (_, row) => unitRow(design, largest, row));
  const orientations = orientationsOf(design);
  const oriented = rows.map((_, row) => orientedRow(rows, orientations, row));
  const found = largestMargin(oriented, firstWorking(oriented), solve);
  if (found === null) return null;
  const mapped = (v: readonly number[]): number[] | null => mappedBack(design, rows, largest, coefficientsOf(design, orientations, v), largestMean);
  // Raising can push a column far below its largest entry past the doubles once mapped back; the found point may not.
  return mapped(raisedOneSigned(oriented, orientations, found)) ?? mapped(found);
}
