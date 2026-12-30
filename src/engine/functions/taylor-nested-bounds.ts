/**
 * A function call whose argument lost a coefficient below the normal doubles (#737, nested arguments). The function's
 * own route reads its argument's plain coefficients as exact, so EXP(700 + 2^−1100·x) answered e^700 and 0, where the
 * true x coefficient is e^700·2^−1100. Here the recurrence is worked again on the argument's bounded coefficients, as its
 * view carries them: every output coefficient whose step reads a loss, through a term whose other factor is not an exact
 * 0, is checked against that bound, and carried through it unless it is exactly its bound (a kept coefficient may still
 * be off by its bound's width, which a later cancellation can lift). Only an argument whose start is trusted has a route
 * here. Pure.
 */

import { isBounded, isExactZero, isSupportedFactor, showsLoss, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import { keptFrom, termReadsLoss, unbounded, type RangeKept, type Read, type SeriesView } from "./taylor-rational-bounds";
import { boundedExpSeries, boundedSineCosine, type Series } from "./taylor-series-math";

/** A function's bounded recurrence: each series' step k sums terms w·a_j·g_{k−j} (j ≥ 1) over the series g its partner
 *  names, and the call answers the series `answer` names. */
export interface NestedRecurrence {
  series: readonly (readonly Bounded[])[];
  partners: readonly number[];
  answer: number;
}

/** A function's bounded recurrence from its argument's plain series and bounded coefficients; null where it bounds nothing. */
type NestedRule = (a: Series, argument: readonly Bounded[]) => NestedRecurrence | null;

const alone = (series: readonly Bounded[] | null): NestedRecurrence | null => (series === null ? null : { series: [series], partners: [0], answer: 0 });

const paired = (pair: { sine: Bounded[]; cosine: Bounded[] } | null, answer: number): NestedRecurrence | null =>
  pair === null ? null : { series: [pair.sine, pair.cosine], partners: [1, 0], answer };

const NESTED_RULES: Readonly<Record<string, NestedRule>> = {
  EXP: (a, argument) => alone(boundedExpSeries(a, argument)),
  SIN: (a, argument) => paired(boundedSineCosine(a, false, argument), 0),
  COS: (a, argument) => paired(boundedSineCosine(a, false, argument), 1),
  SINH: (a, argument) => paired(boundedSineCosine(a, true, argument), 0),
  COSH: (a, argument) => paired(boundedSineCosine(a, true, argument), 1),
};

/** Whether `name`'s rule has a route for a bounded argument. */
export const hasNestedRoute = (name: string): boolean => Object.hasOwn(NESTED_RULES, name);

/** The route name a reading lists to read calls to `name` on their argument's bounds; no worksheet function has it. */
export const nestedRouteName = (name: string): string => `${name} (bounded argument)`;

// A coefficient's bound that is no exact 0 is read as nonzero; only its zero-ness reaches termReadsLoss.
const NOT_EXACT_ZERO = 1;

/** A coefficient as a term reads it: an exact 0 only where its bound is, which a plain 0 lost to underflow is not. */
export const readOf = (lost: boolean, bound: Bounded | undefined): Read => {
  const known = bound ?? UNBOUNDED;
  return { value: isExactZero(known) ? 0 : NOT_EXACT_ZERO, lost, bounded: !lost || isSupportedFactor(known) };
};

/** Per coefficient of each series, whether its step reads a loss (termReadsLoss): a term a_j·g_{k−j} whose argument
 *  coefficient `argument` reads as lost, or whose partner coefficient is reached, beside a factor that is not an exact 0. */
export function lossReach({ series, partners }: NestedRecurrence, argument: (j: number) => Read): boolean[][] {
  const reached: boolean[][] = series.map(() => []);
  const length = series[0]?.length ?? 0;
  Array.from({ length }, (_, k) => k).forEach((k) =>
    series.forEach((_, s) => {
      const partner = partners[s] ?? s;
      const readsLoss = (j: number): boolean => termReadsLoss(argument(j), readOf(reached[partner]?.[k - j] === true, series[partner]?.[k - j]));
      reached[s]?.push(Array.from({ length: k }, (_, i) => i + 1).some(readsLoss));
    }),
  );
  return reached;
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
 * argument coefficient is: `own` stands. A coefficient whose step the loss does not reach (lossReach) is read through `own`.
 */
export function nestedCallKept(name: string, plain: Series, argument: SeriesView, own: SeriesView): RangeKept | null {
  const rule = hasNestedRoute(name) ? NESTED_RULES[name] : undefined;
  if (rule === undefined || !readsLostArgument(argument)) return null;
  const argumentBounds = argument.bounds();
  const recurrence = rule(argument.plain, argumentBounds);
  if (recurrence === null) return unbounded(plain);
  const bounded = recurrence.series[recurrence.answer] ?? [];
  const reached = lossReach(recurrence, (j) => readOf(argument.trusted[j] !== true, argumentBounds[j]));
  const [ownBounds, checked] = [own.bounds(), checkedAt(plain, reached[recurrence.answer] ?? [], bounded)];
  const merged = plain.map((_, k) => (checked[k] === true ? bounded[k] : ownBounds[k]) ?? UNBOUNDED);
  return keptFrom(plain, checked, () => merged, own.trusted);
}
