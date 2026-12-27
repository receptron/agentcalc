/**
 * What a consumer reads of a function call's series. A function's recurrence rightly answers 0, or a subnormal with few
 * digits, for a coefficient below the normal doubles, but a later large factor would lift that value as if it were
 * exact. Such a coefficient is trusted only where the function's scaled route shows it an exact 0 (a structural zero, as
 * SIN's even coefficients at 0) or bounds it not at all; otherwise consumers carry it by that route's bound, and keep
 * their plain answer only within it. Every other coefficient is taken as exact, as for any node. Pure.
 */

import { exact, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import type { SeriesView } from "./taylor-rational-bounds";
import { boundedExpSeries, boundedLnSeries, boundedSineCosine, type Series } from "./taylor-series-math";

type BoundedRule = (a: Series) => readonly Bounded[] | null;

const BOUNDED_RULES: Readonly<Record<string, BoundedRule>> = {
  EXP: boundedExpSeries,
  LN: boundedLnSeries,
  SIN: (a) => boundedSineCosine(a, false)?.sine ?? null,
  COS: (a) => boundedSineCosine(a, false)?.cosine ?? null,
  SINH: (a) => boundedSineCosine(a, true)?.sine ?? null,
  COSH: (a) => boundedSineCosine(a, true)?.cosine ?? null,
};

const SMALLEST_NORMAL = 2 ** -1022;

const mayHaveLost = (value: number): boolean => Math.abs(value) < SMALLEST_NORMAL;
const isExactZero = ({ value, uncertainty }: Bounded): boolean => value.mantissa === 0 && uncertainty.mantissa === 0;
// The route bounds nothing only past its exponent range, below any value a lift by doubles brings back.
const isBounded = ({ uncertainty }: Bounded): boolean => Number.isFinite(uncertainty.mantissa);
const standsAsExact = (value: number, bound: Bounded): boolean => !mayHaveLost(value) || isExactZero(bound) || !isBounded(bound);

/** The view of a call to `name` on `args` that answered `plain`; null where its rule has no bounded route here, or none of
 *  its coefficients is 0 or below the normal doubles, or the route takes no part: the plain coefficients stand as exact. */
export function functionView(name: string, args: readonly Series[], plain: Series): SeriesView | null {
  const [a] = args;
  const rule = BOUNDED_RULES[name];
  if (rule === undefined || a === undefined || args.length !== 1 || !plain.some(mayHaveLost)) return null;
  const bounded = rule(a);
  if (bounded === null) return null;
  const boundAt = (k: number): Bounded => bounded[k] ?? UNBOUNDED;
  const trusted = plain.map((value, k) => standsAsExact(value, boundAt(k)));
  return { plain, trusted, bounds: () => plain.map((value, k) => (trusted[k] ? exact(value) : boundAt(k))) };
}
