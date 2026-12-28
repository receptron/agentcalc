/**
 * A function call whose argument lost a coefficient below the normal doubles (#737, nested arguments). The function's
 * own route reads its argument's plain coefficients as exact, so EXP(700 + 2^−1100·x) answered e^700 and 0, where the
 * true x coefficient is e^700·2^−1100. Here the recurrence is worked again on the argument's bounded coefficients, as its
 * view carries them: every output coefficient that reads a coefficient not trusted is checked against that bound, and
 * carried through it unless it is exactly its bound (a kept coefficient may still be off by its bound's width, which a
 * later cancellation can lift). Only an argument whose start is trusted has a route here. Pure.
 */

import { isBounded, showsLoss, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import { keptFrom, unbounded, type RangeKept, type SeriesView } from "./taylor-rational-bounds";
import { boundedExpSeries, boundedSineCosine, type Series } from "./taylor-series-math";

/** A function's bounded series from its argument's plain series and bounded coefficients; null where it bounds nothing. */
type NestedRule = (a: Series, argument: readonly Bounded[]) => readonly Bounded[] | null;

const NESTED_RULES: Readonly<Record<string, NestedRule>> = {
  EXP: (a, argument) => boundedExpSeries(a, argument),
  SIN: (a, argument) => boundedSineCosine(a, false, argument)?.sine ?? null,
  COS: (a, argument) => boundedSineCosine(a, false, argument)?.cosine ?? null,
  SINH: (a, argument) => boundedSineCosine(a, true, argument)?.sine ?? null,
  COSH: (a, argument) => boundedSineCosine(a, true, argument)?.cosine ?? null,
};

/** Whether `name`'s rule has a route for a bounded argument. */
export const hasNestedRoute = (name: string): boolean => Object.hasOwn(NESTED_RULES, name);

/** The route name a reading lists to read calls to `name` on their argument's bounds; no worksheet function has it. */
export const nestedRouteName = (name: string): string => `${name} (bounded argument)`;

/** Per output coefficient, whether its recurrence reads an argument coefficient past the start that is not trusted. */
function affectedBy(trusted: readonly boolean[]): boolean[] {
  const seen = { lost: false };
  return trusted.map((isTrusted, k) => {
    seen.lost ||= k > 0 && !isTrusted;
    return seen.lost;
  });
}

/** Whether a call on `argument` has a nested route: its start is trusted and a later coefficient is not. */
export const readsLostArgument = ({ trusted }: SeriesView): boolean => trusted[0] === true && trusted.slice(1).includes(false);

/** Per output coefficient, whether it is checked on the argument's bounds: affected, and not a plain 0 whose bound holds 0
 *  and reaches normal sizes, which is read as the call's own view reads it (#796's cancellation, as in functionView). */
const checkedAt = (plain: Series, affected: readonly boolean[], bounded: readonly Bounded[]): boolean[] =>
  plain.map((value, k) => affected[k] === true && !(value === 0 && isBounded(bounded[k] ?? UNBOUNDED) && !showsLoss(bounded[k] ?? UNBOUNDED)));

/**
 * The kept answer of a call to `name` that answered `plain` on an argument read through `argument`, its own view without
 * the argument's bounds being `own`; null where the rule has no such route, the argument's start is not trusted, or every
 * argument coefficient is: `own` stands. A coefficient that reads no lost argument coefficient is read through `own`.
 */
export function nestedCallKept(name: string, plain: Series, argument: SeriesView, own: SeriesView): RangeKept | null {
  const rule = hasNestedRoute(name) ? NESTED_RULES[name] : undefined;
  const affected = affectedBy(argument.trusted);
  if (rule === undefined || !readsLostArgument(argument)) return null;
  const bounded = rule(argument.plain, argument.bounds());
  if (bounded === null) return unbounded(plain);
  const [ownBounds, checked] = [own.bounds(), checkedAt(plain, affected, bounded)];
  const merged = plain.map((_, k) => (checked[k] === true ? bounded[k] : ownBounds[k]) ?? UNBOUNDED);
  return keptFrom(plain, checked, () => merged, own.trusted);
}
