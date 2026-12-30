/**
 * A function call whose argument lost a coefficient below the normal doubles (#737, nested arguments). The function's
 * own route reads its argument's plain coefficients as exact, so EXP(700 + 2^−1100·x) answered e^700 and 0, where the
 * true x coefficient is e^700·2^−1100. Here the recurrence is worked again on the argument's bounded coefficients, as its
 * view carries them: every output coefficient from the first lost argument coefficient on is checked against that bound,
 * which also catches the recurrence's own losses there. Of those, a coefficient whose step reads a loss, through a term
 * whose other factor is not an exact 0, is carried through its bound unless it is exactly that bound (a kept coefficient
 * may still be off by its bound's width, which a later cancellation can lift); any other is read as the call without
 * the loss reads it. Only an argument whose start is trusted has a route here. Pure.
 */

import { boundKeepsPlain, isBounded, isExactZero, isSupportedFactor, liesBelowNormal, showsLoss, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import { keptFrom, termReadsLoss, unbounded, type BoundedSeries, type RangeKept, type Read, type SeriesView } from "./taylor-rational-bounds";
import { boundedExpSeries, boundedSineCosine, expSeries, inexactBelowNormal, inexactQuotientBelowNormal, sineCosine, type Series } from "./taylor-series-math";

/** A function's bounded recurrence: each series' step k sums terms j·a_j·g_{k−j} (j ≥ 1) over the series g its partner
 *  names and divides by k, `plain` holding the series as the doubles work them; the call answers the series `answer` names. */
export interface NestedRecurrence {
  series: readonly (readonly Bounded[])[];
  plain: readonly Series[];
  partners: readonly number[];
  answer: number;
}

/** A function's bounded recurrence from its argument's plain series and bounded coefficients; null where it bounds nothing. */
type NestedRule = (a: Series, argument: readonly Bounded[]) => NestedRecurrence | null;

const alone = (series: readonly Bounded[] | null, plain: Series): NestedRecurrence | null =>
  series === null ? null : { series: [series], plain: [plain], partners: [0], answer: 0 };

const pairOf = (a: Series, hyperbolic: boolean, argument: readonly Bounded[], answer: number): NestedRecurrence | null => {
  const [pair, plain] = [boundedSineCosine(a, hyperbolic, argument), sineCosine(a, hyperbolic)];
  return pair === null ? null : { series: [pair.sine, pair.cosine], plain: [plain.sine, plain.cosine], partners: [1, 0], answer };
};

const NESTED_RULES: Readonly<Record<string, NestedRule>> = {
  EXP: (a, argument) => alone(boundedExpSeries(a, argument), expSeries(a)),
  SIN: (a, argument) => pairOf(a, false, argument, 0),
  COS: (a, argument) => pairOf(a, false, argument, 1),
  SINH: (a, argument) => pairOf(a, true, argument, 0),
  COSH: (a, argument) => pairOf(a, true, argument, 1),
};

/** Whether `name`'s rule has a route for a bounded argument. */
export const hasNestedRoute = (name: string): boolean => Object.hasOwn(NESTED_RULES, name);

/** The route name a reading lists to read calls to `name` on their argument's bounds; no worksheet function has it. */
export const nestedRouteName = (name: string): string => `${name} (bounded argument)`;

/** The route name a reading lists to carry, of such a call, only the coefficients a lost argument coefficient reaches. */
export const reachedRouteName = (name: string): string => `${name} (bounded argument, reached coefficients)`;

const NESTED_NAMES = Object.keys(NESTED_RULES);

/** Whether a reading carries every nested coefficient from the first loss on but not the narrowed carrying: it vetoes only
 *  at nested calls, since its carried widths of coefficients no loss reaches would refuse right answers a later step
 *  lifts, which the narrowed reading reads instead; its calls' checks still catch what a carried width exposes in them. */
export const vetoesOnlyAtNestedCalls = (routes: readonly string[]): boolean =>
  NESTED_NAMES.some((name) => routes.includes(nestedRouteName(name))) && !NESTED_NAMES.some((name) => routes.includes(reachedRouteName(name)));

// A coefficient's bound that is no exact 0 is read as nonzero; only its zero-ness reaches termReadsLoss.
const NOT_EXACT_ZERO = 1;

/** A coefficient as a term reads it: an exact 0 only where its bound is, which a plain 0 lost to underflow is not. */
export const readOf = (lost: boolean, bound: Bounded | undefined): Read => {
  const known = bound ?? UNBOUNDED;
  return { value: isExactZero(known) ? 0 : NOT_EXACT_ZERO, lost, bounded: !lost || isSupportedFactor(known) };
};

// The plain recurrence loses a coefficient the doubles cannot hold, so a step reading it reads a loss as a reached one is.
const partnerLost = (reached: boolean, bound: Bounded | undefined): boolean => reached || bound === undefined || !isBounded(bound) || liesBelowNormal(bound);

const termIndices = (k: number): number[] => Array.from({ length: k }, (_, i) => i + 1);

/** Whether the doubles' step k over `partner` lost bits below the normal numbers: in j·a_j, in its product with
 *  g_{k−j}, or in the quotient by k. */
function plainStepLoses(a: Series, partner: Series, k: number): boolean {
  const at = (series: Series, i: number): number => series[i] ?? 0;
  const products = termIndices(k).some((j) => inexactBelowNormal(j, at(a, j)) || inexactBelowNormal(j * at(a, j), at(partner, k - j)));
  const stepSum = termIndices(k).reduce((total, j) => total + j * at(a, j) * at(partner, k - j), 0);
  return products || inexactQuotientBelowNormal(stepSum, k);
}

/** Per coefficient of each series, whether its step reads a loss (termReadsLoss): a term a_j·g_{k−j} whose argument
 *  coefficient `argument` reads as lost, or whose partner coefficient is reached or lost by the doubles themselves
 *  (partnerLost), beside a factor that is not an exact 0; or whether the doubles' step over `a` lost bits itself. */
export function lossReach({ series, plain, partners }: NestedRecurrence, argument: (j: number) => Read, a: Series): boolean[][] {
  const reached: boolean[][] = series.map(() => []);
  const length = series[0]?.length ?? 0;
  Array.from({ length }, (_, k) => k).forEach((k) =>
    series.forEach((_, s) => {
      const partner = partners[s] ?? s;
      const readsLoss = (j: number): boolean =>
        termReadsLoss(argument(j), readOf(partnerLost(reached[partner]?.[k - j] === true, series[partner]?.[k - j]), series[partner]?.[k - j]));
      reached[s]?.push(termIndices(k).some(readsLoss) || plainStepLoses(a, plain[partner] ?? [], k));
    }),
  );
  return reached;
}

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

/** `kept` with the bound of each coefficient `carried` does not mark taken from `own`: a coefficient no loss reaches has
 *  the value the call without the loss gives it. Which coefficients are trusted stays `kept`'s, so every consumer and
 *  outer call checks what it checked before, now against that value. */
function carriedOnlyWhere(kept: RangeKept, carried: readonly boolean[], own: SeriesView): RangeKept {
  const bounds = (): BoundedSeries => {
    const [mine, theirs] = [kept.view.bounds(), own.bounds()];
    return mine.map((bound, k) => (carried[k] === true ? bound : (theirs[k] ?? UNBOUNDED)));
  };
  return { ...kept, view: { ...kept.view, bounds } };
}

/** Per coefficient, whether the narrowed reading carries it through its bound: the loss reaches it, or its check failed. */
const carriedAt = (plain: Series, checked: readonly boolean[], reached: readonly boolean[], bounded: readonly Bounded[]): boolean[] => {
  const carried = plain.map((value, k) => reached[k] === true || (checked[k] === true && !boundKeepsPlain(value, bounded[k] ?? UNBOUNDED)));
  return checkedAt(plain, carried, bounded);
};

/**
 * The kept answer of a call to `name` that answered `plain` on an argument read through `argument`, its own view without
 * the argument's bounds being `own`; null where the rule has no such route, the argument's start is not trusted, or every
 * argument coefficient is: `own` stands. Every coefficient from the first loss on is checked and carried through its
 * bound; with `reachedOnly`, only those the loss reaches (lossReach) or the check refuses are, every other taking `own`'s.
 */
export function nestedCallKept(name: string, plain: Series, argument: SeriesView, own: SeriesView, reachedOnly = false): RangeKept | null {
  const rule = hasNestedRoute(name) ? NESTED_RULES[name] : undefined;
  if (rule === undefined || !readsLostArgument(argument)) return null;
  const argumentBounds = argument.bounds();
  const recurrence = rule(argument.plain, argumentBounds);
  if (recurrence === null) return unbounded(plain);
  const bounded = recurrence.series[recurrence.answer] ?? [];
  const [ownBounds, checked] = [own.bounds(), checkedAt(plain, affectedBy(argument.trusted), bounded)];
  const merged = plain.map((_, k) => (checked[k] === true ? bounded[k] : ownBounds[k]) ?? UNBOUNDED);
  const kept = keptFrom(plain, checked, () => merged, own.trusted);
  if (!reachedOnly) return kept;
  const reached = lossReach(recurrence, (j) => readOf(argument.trusted[j] !== true, argumentBounds[j]), argument.plain)[recurrence.answer] ?? [];
  return carriedOnlyWhere(kept, carriedAt(plain, checked, reached, bounded), own);
}
