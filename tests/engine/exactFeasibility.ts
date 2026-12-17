// Whether a set of linear rows has a point that meets every one exactly: phase 1 of the simplex method on BigInt
// fractions with Bland's rule, so it always ends. It shares no code with the engine.

import { dividedBy, minus, plus, rationalOf, times, type Rational } from "./exactRational.ts";

/** One row as normal·x ≤ rhs, or = rhs for an equality. */
export interface LinearRow {
  normal: readonly number[];
  rhs: number;
  isEquality: boolean;
}

interface Tableau {
  rows: Rational[][];
  basis: number[];
  cost: Rational[];
}

const ZERO: Rational = { numerator: 0n, denominator: 1n };
const ONE: Rational = { numerator: 1n, denominator: 1n };
const isNegative = (value: Rational): boolean => value.numerator < 0n;
const isPositive = (value: Rational): boolean => value.numerator > 0n;

/** Each row over z = x − lower ≥ 0, with its slack and its artificial, the rhs last, negated where needed so the rhs is
 *  ≥ 0; the artificials are the starting basis and their sum the cost. */
function startingTableau(rows: readonly LinearRow[], lower: readonly number[]): Tableau {
  const n = lower.length;
  const width = n + 2 * rows.length + 1;
  const built = rows.map((row, at) => {
    const shifted = minus(
      rationalOf(row.rhs),
      row.normal.reduce((sum, value, k) => plus(sum, times(rationalOf(value), rationalOf(lower[k] ?? 0))), ZERO),
    );
    const entries = Array.from({ length: width }, (_, col): Rational => {
      if (col < n) return rationalOf(row.normal[col] ?? 0);
      if (col === n + at) return row.isEquality ? ZERO : ONE;
      if (col === n + rows.length + at) return ONE;
      return col === width - 1 ? shifted : ZERO;
    });
    const flip = isNegative(shifted);
    return entries.map((value, col) => (flip && col !== n + rows.length + at ? times(value, { numerator: -1n, denominator: 1n }) : value));
  });
  const isArtificial = (col: number): boolean => col >= n + rows.length && col < width - 1;
  const cost = Array.from({ length: width }, (_, col) => (isArtificial(col) ? ZERO : built.reduce((sum, row) => minus(sum, row[col] ?? ZERO), ZERO)));
  return { rows: built, basis: rows.map((_, at) => n + rows.length + at), cost };
}

/** The tableau after `entering` replaces the basis variable of row `leaving`. */
function pivoted(tableau: Tableau, leaving: number, entering: number): Tableau {
  const pivotRow = tableau.rows[leaving] ?? [];
  const pivot = pivotRow[entering] ?? ONE;
  const normalised = pivotRow.map((value) => dividedBy(value, pivot));
  const eliminate = (row: Rational[]): Rational[] => {
    const factor = row[entering] ?? ZERO;
    return factor.numerator === 0n ? row : row.map((value, col) => minus(value, times(factor, normalised[col] ?? ZERO)));
  };
  return {
    rows: tableau.rows.map((row, at) => (at === leaving ? normalised : eliminate(row))),
    basis: tableau.basis.map((variable, at) => (at === leaving ? entering : variable)),
    cost: eliminate(tableau.cost),
  };
}

/** The row the entering column leaves by: least ratio rhs / entry over positive entries, ties to the least basis
 *  variable (Bland); −1 when no entry is positive. */
function leavingRow(tableau: Tableau, entering: number): number {
  const last = tableau.cost.length - 1;
  return tableau.rows.reduce((best, row, at) => {
    const entry = row[entering] ?? ZERO;
    if (!isPositive(entry)) return best;
    if (best < 0) return at;
    const ratio = dividedBy(row[last] ?? ZERO, entry);
    const bestRow = tableau.rows[best] ?? [];
    const bestRatio = dividedBy(bestRow[last] ?? ZERO, bestRow[entering] ?? ONE);
    const order = minus(ratio, bestRatio);
    if (isNegative(order)) return at;
    return order.numerator === 0n && (tableau.basis[at] ?? 0) < (tableau.basis[best] ?? 0) ? at : best;
  }, -1);
}

/** The tableau at phase 1's optimum: pivot on the least column of negative reduced cost (Bland) until there is none. */
function optimised(tableau: Tableau): Tableau {
  const entering = tableau.cost.slice(0, -1).findIndex(isNegative);
  if (entering < 0) return tableau;
  const leaving = leavingRow(tableau, entering);
  return leaving < 0 ? tableau : optimised(pivoted(tableau, leaving, entering));
}

/** Whether some x ≥ `lower` meets every row exactly; `lower` must be finite. Phase 1 minimises the artificials' sum,
 *  which reaches 0 exactly when such an x exists. */
export function hasExactlyFeasiblePoint(rows: readonly LinearRow[], lower: readonly number[]): boolean {
  if (rows.length === 0) return true;
  const final = optimised(startingTableau(rows, lower));
  return (final.cost[final.cost.length - 1] ?? ZERO).numerator === 0n;
}
