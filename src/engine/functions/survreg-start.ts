/**
 * SURVREG's fallback start, as one rule: fit without the censored subjects whose curvature in the slopes swallows the
 * events', then take the least slopes (in length) that hold each of them log |x̃|² below the line, where its curvature
 * in the slopes, at most e^u·|x̃|² under every law, is of one event's order. The least slopes are QUADPROG's program
 * (minimise ½|b|² subject to −x·b ≤ −target). Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { solveQuadraticProgram } from "./quadratic-program-math";

/** One subject held below the line: its covariates and the least x·b it must reach. */
export interface HeldRow {
  x: readonly number[];
  target: number;
}

const identity = (width: number): number[][] => Array.from({ length: width }, (_, j) => Array.from({ length: width }, (_value, h) => (j === h ? 1 : 0)));

/** The least b with x·b ≥ target for every row; null where no b holds them all (opposed rows) or none is given. */
export function leastHolding(rows: readonly HeldRow[], width: number): number[] | null {
  if (rows.length === 0) return null;
  const optimum = solveQuadraticProgram({
    q: identity(width),
    c: Array.from({ length: width }, () => 0),
    inequalities: { coefficients: rows.map((row) => row.x.map((value) => -value)), rhs: rows.map((row) => -row.target) },
    equalities: { coefficients: [], rhs: [] },
    bounds: Array.from({ length: width }, () => ({ lower: Number.NEGATIVE_INFINITY, upper: Number.POSITIVE_INFINITY })),
  });
  return isSpreadsheetErrorValue(optimum) ? null : optimum.x;
}
