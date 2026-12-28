/**
 * The largest-margin start's program in its free form: "maximise t over (d, u, t) with every row's mean Aᵢd at least
 * t, every row's terms Σ|Aᵢⱼ|uⱼ at most 1 and u ≥ |d|", A the design with each column in units of its largest entry,
 * solved by LINPROG. The oriented program finds the same optimum in exact arithmetic; their floating-point pivots
 * differ, so each can reach a start the other's rounding misses. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { unmetered } from "../workMeter";
import { solveLinearProgram, type LinearRows } from "./linear-program-math";

// The largest share any mean can be of its row's terms; it bounds t, so the program is bounded.
const MOST_SHARE = 1;

/** The cells of the program's tableau for m rows and n columns, its rows and columns as the simplex lays them out:
 *  every free d split in two, a slack per row, and one row spare for each bound. */
export const freeTableauCells = (m: number, n: number): number => {
  const programRows = 2 * m + 2 * n + 1;
  const programColumns = 3 * n + 1;
  return (programRows + 1) * (programColumns + 2 * programRows + 1);
};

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

/** d, in the columns' units, at the free program's optimum over `rows` (n columns) within `budget` cell updates;
 *  null where it fails or finds no positive margin. */
export function freeMarginPoint(rows: readonly number[][], n: number, budget: number): number[] | null {
  const columns = Array.from({ length: n }, () => 0);
  const bounds = [
    ...columns.map(() => ({ lower: -Infinity, upper: Infinity })),
    ...columns.map(() => ({ lower: 0, upper: Infinity })),
    { lower: -Infinity, upper: MOST_SHARE },
  ];
  const c = [...columns, ...columns, -1];
  const spec = { c, inequalities: marginRows(rows, n), equalities: { coefficients: [], rhs: [] }, bounds, whole: bounds.map(() => false) };
  const optimum = solveLinearProgram(spec, unmetered, budget);
  return isSpreadsheetErrorValue(optimum) || !(-optimum.fun > 0) ? null : optimum.x.slice(0, n);
}
