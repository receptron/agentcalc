/**
 * IMPUTE's "iterative" rule, as scikit-learn's IterativeImputer at its defaults: the missing cells start at
 * their column's mean; then, round by round, each column with a missing cell (fewest missing first, ties in
 * column order) is fitted by BayesianRidge on the other columns over the rows that know it, and its missing
 * cells are set to the fit's prediction from those rows' current values. The rounds stop once one changes the
 * table by less than TOLERANCE × the largest known magnitude, in the largest row sum of absolute changes
 * (numpy's matrix ∞-norm), or after MAX_ROUNDS; a round that changes nothing ends them too, as every later
 * round would repeat it. A table with one column that has a known value is
 * filled by the mean, as scikit-learn returns its first fill there. Rows are numbers, NaN where missing;
 * a column with no known value stays NaN. Pure.
 */

import { NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { bayesianRidge, type FitWork } from "./bayesian-ridge-math";
import { exactMean } from "./exactMoments";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";

export const MAX_ROUNDS = 10;
const TOLERANCE = 1e-3;

/** What the fits may still take, in sweepWork's, updateWork's and prepareWork's units, and the fits begun. */
export interface WorkBudget {
  work: number;
  fits: number;
}

/** The cells the rounds may change, by row; the columns imputed, in their order; the stopping threshold; the budget. */
interface Plan {
  missing: boolean[][];
  order: number[];
  threshold: number;
  budget: WorkBudget;
}

const knownValues = (rows: Matrix, column: number): number[] => rows.map((row) => row[column] ?? Number.NaN).filter((value) => !Number.isNaN(value));

/** Each column's missing cells set to its mean; a column with no known value is left NaN. */
function meanFilled(rows: Matrix): Matrix {
  const width = rows[0]?.length ?? 0;
  const means = Array.from({ length: width }, (_, column) => {
    const known = knownValues(rows, column);
    return known.length > 0 ? exactMean(known) : Number.NaN;
  });
  return rows.map((row) => row.map((value, column) => (Number.isNaN(value) ? (means[column] ?? Number.NaN) : value)));
}

/** `cost` taken from the budget before the work it pays for; false, and nothing taken, when it would overdraw. */
function debited(budget: WorkBudget, cost: number): boolean {
  if (cost > budget.work) return false;
  budget.work -= cost;
  return true;
}

/** A fit's counter, each sweep and update paid for from the budget before it runs. */
const fitWork = (budget: WorkBudget, rowCount: number, width: number): FitWork => ({
  sweeps: 0,
  updates: 0,
  mayRun: () => debited(budget, sweepWork(rowCount, width)),
  mayUpdate: () => debited(budget, updateWork(rowCount, width)),
});

/** Column `column` refitted on the others over its known rows, its missing cells set to the prediction (in place). */
function imputeColumn(table: Matrix, plan: Plan, column: number): SpreadsheetError | undefined {
  const { missing, budget } = plan;
  const width = table[0]?.length ?? 0;
  if (!debited(budget, prepareWork(table.length, width))) return NUM_ERROR;
  budget.fits += 1;
  const predictors = (table[0] ?? []).map((_, index) => index).filter((index) => index !== column);
  const known = table.filter((_, row) => !missing[row]?.[column]);
  const fit = bayesianRidge(
    { ys: known.map((row) => row[column] ?? 0), columns: predictors.map((index) => known.map((row) => row[index] ?? 0)) },
    fitWork(budget, table.length, width),
  );
  if (isSpreadsheetErrorValue(fit)) return fit;
  table.forEach((row, at) => {
    if (missing[at]?.[column])
      row[column] =
        dot(
          predictors.map((index) => row[index] ?? 0),
          fit.coefficients,
        ) + fit.intercept;
  });
  return undefined;
}

/** One round over the plan's columns, Gauss–Seidel: each fit sees the columns imputed before it. */
function round(table: Matrix, plan: Plan): Matrix | SpreadsheetError {
  const next = table.map((row) => [...row]);
  const failed = plan.order.reduce<SpreadsheetError | undefined>((error, column) => error ?? imputeColumn(next, plan, column), undefined);
  return failed ?? next;
}

/** numpy's ∞-norm of the matrix of changes: the largest row sum of absolute changes. */
const change = (before: Matrix, after: Matrix): number =>
  after.reduce(
    (largest, row, at) =>
      Math.max(
        largest,
        row.reduce((sum, value, column) => sum + Math.abs(value - (before[at]?.[column] ?? 0)), 0),
      ),
    0,
  );

/** The table after one more round, and whether the rounds stop there: a change below the threshold, or none at
 *  all, as a round that moves nothing starts the next from the same table and every later round repeats it. */
interface RoundState {
  table: Matrix;
  stopped: boolean;
}

function step(state: RoundState | SpreadsheetError, plan: Plan): RoundState | SpreadsheetError {
  if (isSpreadsheetErrorValue(state) || state.stopped) return state;
  const next = round(state.table, plan);
  if (isSpreadsheetErrorValue(next)) return next;
  const moved = change(state.table, next);
  return { table: next, stopped: moved === 0 || moved < plan.threshold };
}

/** Up to MAX_ROUNDS rounds from `start`, holding only the latest table. */
function rounds(start: Matrix, plan: Plan): Matrix | SpreadsheetError {
  const last = Array.from({ length: MAX_ROUNDS }).reduce<RoundState | SpreadsheetError>((state) => step(state, plan), { table: start, stopped: false });
  return isSpreadsheetErrorValue(last) ? last : last.table;
}

/** The columns with a missing cell, fewest missing first and ties in column order, as a stable argsort. */
function imputationOrder(missing: readonly boolean[][], width: number): number[] {
  const counts = Array.from({ length: width }, (_, column) => missing.filter((row) => row[column]).length);
  return counts
    .map((count, column) => ({ count, column }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => a.count - b.count || a.column - b.column)
    .map(({ column }) => column);
}

/** The columns that have a known value, each column's index among the rows' cells. */
const keptColumns = (rows: Matrix, width: number): number[] =>
  Array.from({ length: width }, (_, column) => column).filter((column) => knownValues(rows, column).length > 0);

/** The table with its missing cells imputed; a column with no known value stays NaN. The fits are paid for from
 *  `budget`, and the call is #NUM! when it runs out, or before any fit where the first round's least work passes it. */
export function iterativeFill(rows: Matrix, width: number, budget: WorkBudget = { work: Number.POSITIVE_INFINITY, fits: 0 }): Matrix | SpreadsheetError {
  const kept = keptColumns(rows, width);
  const compact = rows.map((row) => kept.map((column) => row[column] ?? Number.NaN));
  const start = meanFilled(compact);
  const filledCompact = kept.length <= 1 ? start : planned(start, plan(compact, budget));
  if (isSpreadsheetErrorValue(filledCompact)) return filledCompact;
  return expanded(filledCompact, kept, width);
}

/** The compact table's columns put back in their places among `width`, NaN in the others. */
function expanded(compact: Matrix, kept: readonly number[], width: number): Matrix {
  const places = Array.from({ length: width }, (): number | undefined => undefined);
  kept.forEach((column, at) => (places[column] = at));
  return compact.map((row) => places.map((at) => (at === undefined ? Number.NaN : (row[at] ?? Number.NaN))));
}

/** The rounds, refused before any fit where the first round's least work already passes the budget. */
function planned(start: Matrix, fitPlan: Plan): Matrix | SpreadsheetError {
  const least = iterativeWork(start.length, start[0]?.length ?? 0, fitPlan.order.length);
  return least > fitPlan.budget.work ? NUM_ERROR : rounds(start, fitPlan);
}

function plan(compact: Matrix, budget: WorkBudget): Plan {
  const missing = compact.map((row) => row.map(Number.isNaN));
  const largest = compact.flat().reduce((most, value) => (Number.isNaN(value) ? most : Math.max(most, Math.abs(value))), 0);
  return { missing, order: imputationOrder(missing, compact[0]?.length ?? 0), threshold: TOLERANCE * largest, budget };
}

// A sweep's pair takes three dot products and two rotations of its columns, and V's columns turn with it.
const SWEEP_WEIGHT = 3;

/** One SVD sweep's work: rows × columns², weighted for what each pair does. */
export const sweepWork = (rowCount: number, width: number): number => SWEEP_WEIGHT * rowCount * width * width;

/** One α/λ update's work, its squared error: rows × columns. */
export const updateWork = (rowCount: number, width: number): number => rowCount * width;

// Copying, filtering, centring and transposing the table for one fit cost this many updates' worth: measured on
// narrow tables, where that preparation, not the SVD, is most of the time.
const PREPARE_WEIGHT = 24;

/** Preparing one fit's data. */
export const prepareWork = (rowCount: number, width: number): number => PREPARE_WEIGHT * updateWork(rowCount, width);

/** The least work the first round can take: for each column imputed, its preparation, one sweep and one update. */
export const iterativeWork = (rowCount: number, width: number, imputedColumns: number): number =>
  imputedColumns * (prepareWork(rowCount, width) + sweepWork(rowCount, width) + updateWork(rowCount, width));
