/**
 * What a consumer reads of a function call's series. A function's recurrence rightly answers 0, or a subnormal with few
 * digits, for a coefficient below the normal doubles, but a later large factor would lift that value as if it were
 * exact. Such a coefficient is carried by the function's scaled bound where that bound shows a loss: it lies wholly below
 * the normal doubles, or excludes 0. It stands as exact where the bound is an exact 0 (a structural zero, as SIN's even
 * coefficients at 0), holds 0 at normal sizes (the recurrence's own rounding of a cancellation, as on main), or bounds
 * nothing. Consumers keep their plain answer only within a carried bound. Every other coefficient is taken as exact. Pure.
 */

import { scaledSum, type Piece } from "./exact-residual-math";
import { exact, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import type { ScaledNumber } from "./scaledNumber";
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

/** Whether `name`'s rule has a bounded route here. */
export const hasBoundedRoute = (name: string): boolean => Object.hasOwn(BOUNDED_RULES, name);

const SMALLEST_NORMAL_POWER = -1022;
// A bound wholly below 2 to this power stands: no lift by doubles in reach brings it back, and its products and whole
// powers (up to 64) stay inside the exponent range the bounded steps take in, where a deeper one would leave it.
const FAR_BELOW_POWER = -8192;
const SMALLEST_NORMAL = 2 ** SMALLEST_NORMAL_POWER;

const mayHaveLost = (value: number): boolean => Math.abs(value) < SMALLEST_NORMAL;
const isExactZero = ({ value, uncertainty }: Bounded): boolean => value.mantissa === 0 && uncertainty.mantissa === 0;
// The route bounds nothing only past its exponent range, far below any value a lift by doubles brings back.
const isBounded = ({ uncertainty }: Bounded): boolean => Number.isFinite(uncertainty.mantissa);
const sizeOf = ({ mantissa, exponent }: ScaledNumber): Piece => [Math.abs(mantissa), exponent];
const isWhollyBelow = ({ value, uncertainty }: Bounded, power: number): boolean => scaledSum([sizeOf(value), sizeOf(uncertainty), [-1, power]]).mantissa < 0;
const excludesZero = ({ value, uncertainty }: Bounded): boolean =>
  scaledSum([sizeOf(value), [-Math.abs(uncertainty.mantissa), uncertainty.exponent]]).mantissa > 0;
// A bound that reaches normal sizes and holds 0 is taken as the recurrence's own rounding (a cancellation), as on main; an underflow it hides stands.
const showsLoss = (bound: Bounded): boolean =>
  isBounded(bound) && !isExactZero(bound) && !isWhollyBelow(bound, FAR_BELOW_POWER) && (isWhollyBelow(bound, SMALLEST_NORMAL_POWER) || excludesZero(bound));
const standsAsExact = (value: number, bound: Bounded): boolean => !mayHaveLost(value) || !showsLoss(bound);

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
