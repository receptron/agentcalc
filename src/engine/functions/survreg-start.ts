/**
 * SURVREG's fallback start, as one rule: fit without the censored subjects whose curvature in the slopes swallows the
 * events' at the ordinary start; then hold each of them at the standardised log time where its own curvature,
 * |second(u)|·|x̃|², falls to one event's (one already below it is held already), with the slopes nearest that fit's.
 * The level is found on u ≤ 0, where every law's censored curvature rises with u; the nearest slopes are QUADPROG's
 * program (minimise ½|b − from|² subject to −x·b ≤ −target). Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { solveQuadraticProgram } from "./quadratic-program-math";

/** One subject held below the line: its covariates and the least x·b it must reach. */
export interface HeldRow {
  x: readonly number[];
  target: number;
}

// The level needs only its order of magnitude, so the search stops well short of the doubles' precision.
const LEVEL_HALVINGS = 40;
// Every curvature here is at most e^u·|x̃|², and the log of the largest double is below 2^10.
const LEVEL_DOUBLINGS = 11;

/** The u ≤ 0 where weight·curvature(u) falls to one, for a curvature that rises with u there; 0 where it is at most
 *  one already. */
export function heldLevel(curvature: (u: number) => number, weight: number): number {
  const isAbove = (u: number): boolean => weight * curvature(u) > 1;
  if (!isAbove(0)) return 0;
  const low = Array.from({ length: LEVEL_DOUBLINGS }).reduce<number>((u) => (isAbove(u) ? 2 * u : u), -1);
  const interval = Array.from({ length: LEVEL_HALVINGS }).reduce<[number, number]>(
    ([below, above]) => {
      const middle = (below + above) / 2;
      return isAbove(middle) ? [below, middle] : [middle, above];
    },
    [low, 0],
  );
  return interval[0];
}

const identity = (width: number): number[][] => Array.from({ length: width }, (_, j) => Array.from({ length: width }, (_value, h) => (j === h ? 1 : 0)));

/** The b nearest `from` with x·b ≥ target for every row (`from` itself where no row is given); null where no b holds
 *  them all (opposed rows). */
export function nearestHolding(rows: readonly HeldRow[], from: readonly number[]): number[] | null {
  if (rows.length === 0) return [...from];
  const optimum = solveQuadraticProgram({
    q: identity(from.length),
    c: from.map((value) => -value),
    inequalities: { coefficients: rows.map((row) => row.x.map((value) => -value)), rhs: rows.map((row) => -row.target) },
    equalities: { coefficients: [], rhs: [] },
    bounds: from.map(() => ({ lower: Number.NEGATIVE_INFINITY, upper: Number.POSITIVE_INFINITY })),
  });
  return isSpreadsheetErrorValue(optimum) ? null : optimum.x;
}
