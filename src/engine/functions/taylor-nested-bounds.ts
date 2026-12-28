/**
 * A function call whose argument lost a coefficient below the normal doubles (#737, nested arguments). The function's
 * own route reads its argument's plain coefficients as exact, so EXP(700 + 2^−1100·x) answered e^700 and 0, where the
 * true x coefficient is about 7.5E−28. Here the recurrence is worked again on the argument's bounded coefficients, as its
 * view carries them: every output coefficient that reads a coefficient not trusted is checked against that bound, and
 * carried through it where it cannot stand as exact. Only an argument whose start is trusted has a route here. Pure.
 */

import { boundKeepsPlain, exact, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import { plainValue } from "./scaledNumber";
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

const SMALLEST_NORMAL = 2 ** -1022;

/** An affected coefficient's bound, or its plain value as exact where that is a normal double the bound keeps and rounds
 *  to: a function's normal coefficient is read as exact, as its own view reads it, unless the lost argument moved it. */
const readAffected = (value: number, bound: Bounded): Bounded =>
  Math.abs(value) >= SMALLEST_NORMAL && boundKeepsPlain(value, bound) && plainValue(bound.value) === value ? exact(value) : bound;

/**
 * The kept answer of a call to `name` that answered `plain` on an argument read through `argument`, its own view without
 * the argument's bounds being `own`; null where the rule has no such route, the argument's start is not trusted, or every
 * argument coefficient is: `own` stands. A coefficient that reads no lost argument coefficient is read through `own`.
 */
export function nestedCallKept(name: string, plain: Series, argument: SeriesView, own: SeriesView): RangeKept | null {
  const rule = hasNestedRoute(name) ? NESTED_RULES[name] : undefined;
  const affected = affectedBy(argument.trusted);
  if (rule === undefined || argument.trusted[0] !== true || !affected.includes(true)) return null;
  const bounded = rule(argument.plain, argument.bounds());
  if (bounded === null) return unbounded(plain);
  const ownBounds = own.bounds();
  const merged = plain.map((value, k) => (affected[k] === true ? readAffected(value, bounded[k] ?? UNBOUNDED) : (ownBounds[k] ?? UNBOUNDED)));
  return keptFrom(plain, affected, () => merged, own.trusted);
}
