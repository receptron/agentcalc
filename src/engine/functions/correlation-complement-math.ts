/**
 * 1 − r² of paired data, as the share of one side's spread that its least-squares line on the other leaves:
 * ‖e‖²/‖ỹ‖² for the residual e of centred y on centred x. Formed from r and subtracted, it rounds to 0 once r
 * is within an ulp of ±1, and the tail of r's distribution with it. The residual keeps those digits down to
 * its own rounding, about ε·‖ỹ‖ in each entry, so the share is good to a relative ε·√(n/(1 − r²)).
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { deviationsFromMean } from "./centredDeviations";
import { dot, euclidean } from "./linear-algebra-math";
import type { NumericPairs } from "./numericPairs";
import { pairScaled } from "./pairScale";
import { withinUnitInterval } from "./unitInterval";

// A second pass takes out what the rounded first slope left along the regressor.
const PASSES = 2;
const MIN_PAIRS = 2;

/** `values` less their least-squares multiple of `direction`, whose square is `directionSquare`. */
function residualAlong(values: readonly number[], direction: readonly number[], directionSquare: number): number[] {
  return Array.from({ length: PASSES }).reduce<number[]>(
    (residual) => {
      const slope = dot(direction, residual) / directionSquare;
      return residual.map((value, index) => value - slope * (direction[index] ?? 0));
    },
    [...values],
  );
}

/** The share of `values`' spread left by their line on `direction`, both centred and varying. */
const unexplainedShare = (values: readonly number[], direction: readonly number[]): number =>
  (euclidean(residualAlong(values, direction, dot(direction, direction))) / euclidean(values)) ** 2;

/**
 * 1 − r² for `pairs`; #DIV/0! for fewer than two pairs or a side that never varies, as CORREL. Each side is
 * regressed on the other and the smaller share kept: rounding only adds to a residual, and data in an exact
 * ratio (y = 10⁹·x) leaves none in the direction whose slope is exact.
 */
export const correlationComplement = pairScaled(
  (pairs: NumericPairs): number | SpreadsheetError => {
    if (pairs.ys.length < MIN_PAIRS) return DIV_ZERO_ERROR;
    const [x, y] = [deviationsFromMean(pairs.xs), deviationsFromMean(pairs.ys)];
    if (dot(x, x) === 0 || dot(y, y) === 0) return DIV_ZERO_ERROR;
    return withinUnitInterval(Math.min(unexplainedShare(y, x), unexplainedShare(x, y)));
  },
  { yDegree: 0, xDegree: 0 },
);

// Past this |r| the residual's 1 − r² keeps digits r has lost; nearer 0 it rounds toward 1 and loses r's own.
const SHARPER_ABOVE = 0.5;

/** Whether the share is exactly 0 (a slope that reproduces the data) or √ of it stands above the residual's rounding, ε·√n. */
const isResolved = (complement: number, pairCount: number): boolean => complement === 0 || Math.sqrt(complement) > Number.EPSILON * Math.sqrt(pairCount);

/** 1 − r² from the residual for pairs whose correlation `r` is far enough from 0 for it to be the sharper,
 *  and only where it is resolved: collinear data whose residual is all rounding keeps r's answer. */
export function sharperComplement(pairs: NumericPairs, r: number): number | undefined {
  if (!(Math.abs(r) > SHARPER_ABOVE)) return undefined;
  const complement = correlationComplement(pairs);
  return isSpreadsheetErrorValue(complement) || !isResolved(complement, pairs.ys.length) ? undefined : complement;
}
