/**
 * f^g for series f and g whose plain route, EXP(g·LN f), passes the largest double on the way to finite coefficients.
 * With m = g₀, f^g = f^m · EXP((g − m)·LN f): the exponential then starts at exactly 1, and the terms of order (LN f)²
 * that the plain route sums and cancels are never formed. m is a whole number of at most MOST_START_POWER, or, for a
 * start below the normal doubles, any finite number, whose f^m is Miller's recurrence (taylor-power-start-math). Five
 * series are built interleaved on the bounded scaled route, step 5k + s for coefficient k of the s-th:
 *   L = LN f, E = (g − m)·L, Q = EXP E, P = f^m, H = P·Q,
 * each step reading the bounds of the ones before it, and only H is taken, where every one of its coefficients is
 * vouched for. f and g are taken as exact: the caller admits only exact polynomials at 0. Pure.
 */

import {
  boundedRecurrence,
  boundedStep,
  exact,
  isExactZero,
  rangeKeptParts,
  rounded,
  scaledPart,
  UNBOUNDED,
  type Bounded,
  type ScaledStep,
  type ScaledTerms,
} from "./rangeKeptRecurrence";
import { scaledOf } from "./exact-residual-math";
import { powerStep, viewPowerSeries } from "./taylor-power-start-math";
import type { Series } from "./taylor-series-math";

// Up to f² the base power is a product of exact coefficients; past it, Miller's recurrence rounds and can cancel.
const MOST_START_POWER = 2;
const SERIES_COUNT = 5;
const [LOG, EXPONENT, EXPONENTIAL, BASE_POWER, ANSWER] = [0, 1, 2, 3, 4];
// Below this a power's start has left the normal doubles, and the plain route's EXP starts from a rounded e^(g₀ ln f₀).
const SMALLEST_NORMAL = 2 ** -1022;

interface PowerInputs {
  base: Series;
  /** g − m, its start exactly 0. */
  shifted: Series;
  startPower: number;
}

const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);
const at = (series: Series, k: number): number => series[k] ?? 0;

/** A start the base's power takes as products of its exact coefficients (1, f, or the Cauchy square). */
const isSmallWholeStart = (startPower: number): boolean => Number.isInteger(startPower) && startPower >= 0 && startPower <= MOST_START_POWER;

/** The inputs of the factored route, or null where it does not apply: a base starting above 0, an exponent starting
 *  where `admitsStart` holds and not constant, every coefficient finite. */
function powerInputs(base: Series, exponent: Series, admitsStart: (startPower: number) => boolean): PowerInputs | null {
  const startPower = at(exponent, 0);
  const applies =
    at(base, 0) > 0 && admitsStart(startPower) && exponent.some((value, k) => k > 0 && value !== 0) && [...base, ...exponent].every(Number.isFinite);
  return applies ? { base, shifted: exponent.map((value, k) => (k === 0 ? 0 : value)), startPower } : null;
}

/** Coefficient k of f^m as products of exact coefficients: 1, f, or the Cauchy square. */
function basePowerProducts(base: Series, startPower: number, k: number): Bounded[][] {
  if (startPower === 0) return k === 0 ? [[exact(1)]] : [];
  if (startPower === 1) return [[exact(at(base, k))]];
  return indices(k + 1).map((j) => [exact(at(base, j)), exact(at(base, k - j))]);
}

/** Step 5k + s of the interleaved recurrence. */
const factoredTerms =
  ({ base, shifted, startPower }: PowerInputs): ScaledTerms =>
  (coefficient, step) => {
    const [k, series] = [Math.floor(step / SERIES_COUNT), step % SERIES_COUNT];
    const of = (s: number, j: number): Bounded => coefficient(SERIES_COUNT * j + s);
    const steps: Record<number, () => ScaledStep> = {
      [LOG]: () => logStep(base, k, (j) => of(LOG, j)),
      [EXPONENT]: () => ({ products: indices(k + 1).map((j) => [exact(at(shifted, j)), of(LOG, k - j)]), divisors: [] }),
      [EXPONENTIAL]: () =>
        k === 0
          ? { products: [[exact(1)]], divisors: [] }
          : { products: indices(k).map((i) => [exact(i + 1), of(EXPONENT, i + 1), of(EXPONENTIAL, k - i - 1)]), divisors: [k] },
      [BASE_POWER]: () =>
        isSmallWholeStart(startPower)
          ? { products: basePowerProducts(base, startPower, k), divisors: [] }
          : powerStep(base, startPower, k, (j) => of(BASE_POWER, j)),
      [ANSWER]: () => ({ products: indices(k + 1).map((j) => [of(BASE_POWER, j), of(EXPONENTIAL, k - j)]), divisors: [] }),
    };
    return (steps[series] ?? steps[ANSWER])();
  };

/** LN f's step k: ln f₀ within an ulp (as lnSeries takes Math.log to be; ECMAScript leaves it approximate), then (k f_k − Σ j l_j f_{k−j}) / k / f₀. */
function logStep(base: Series, k: number, log: (j: number) => Bounded): ScaledStep {
  const f0 = at(base, 0);
  if (k === 0) return { products: [[rounded(scaledOf(Math.log(f0)), Number.EPSILON)]], divisors: [] };
  const rest = indices(k - 1).map((i) => [exact(-(i + 1)), log(i + 1), exact(at(base, k - i - 1))]);
  return { products: [[exact(k), exact(at(base, k))], ...rest], divisors: [k, f0] };
}

/** f^g by the factored route, each coefficient vouched for to the scaled route's limit; null where the route does not
 *  apply or does not vouch for every coefficient. */
export function recoveredVariablePower(base: Series, exponent: Series): Series | null {
  const inputs = powerInputs(base, exponent, isSmallWholeStart);
  if (inputs === null) return null;
  const positions = answerPositions(base.length);
  // No plain value is offered, so every coefficient is the bounded route's: finite doubles of this route can still have
  // cancelled or underflowed, and rangeKeptParts keeps a finite plain value unchecked.
  const unknown = indices(SERIES_COUNT * base.length).map(() => Number.NaN);
  const kept = rangeKeptParts(unknown, factoredTerms(inputs), [positions]);
  const answer = positions.map((step) => kept[step] ?? Number.NaN);
  return answer.every(Number.isFinite) ? answer : null;
}

// Twice the factored route's 2^-40 bound; a difference is divided by it, exactly, as a product could round on the subnormal grid.
const SHOWN_WRONG = 2 ** -39;

/** f^g by the factored route where it vouches for every coefficient and shows one of the plain route's (`plain`) off by
 *  more than its own bound, as where EXP(g·LN f) cancels terms far larger than the coefficient; null otherwise. */
export function correctedVariablePower(base: Series, exponent: Series, plain: Series): Series | null {
  const factored = recoveredVariablePower(base, exponent);
  if (factored === null) return null;
  const shownWrong = (value: number, k: number): boolean => !(Math.abs(value - at(factored, k)) / SHOWN_WRONG <= Math.abs(at(factored, k)));
  return plain.some(shownWrong) ? factored : null;
}

const answerPositions = (length: number): number[] => indices(length).map((k) => SERIES_COUNT * k + ANSWER);

/** f^g by the factored route where its start f₀^{g₀} is below the normal doubles, every coefficient taken from the route
 *  and rounded once, one below the normals included (scaledPart); null where the route does not apply or vouch for all.
 *  Only for a series no later step reads, since a division or difference there would lift a coefficient's lost digits. */
export function underflowedVariablePower(base: Series, exponent: Series): Series | null {
  const inputs = powerInputs(base, exponent, Number.isFinite);
  if (inputs === null || !(at(base, 0) ** inputs.startPower < SMALLEST_NORMAL)) return null;
  return scaledPart(SERIES_COUNT * base.length, factoredTerms(inputs), answerPositions(base.length));
}

/** f^g's bounds for a view, for a base starting above 0 and an exponent that varies: Q = EXP((g − m)·LN f) on the bounded
 *  route, times f^m's view bounds (viewPowerSeries); null where the route does not apply. */
export function boundedVariablePower(base: Series, exponent: Series): Bounded[] | null {
  const inputs = powerInputs(base, exponent, Number.isFinite);
  if (inputs === null) return null;
  const steps = boundedRecurrence(SERIES_COUNT * base.length, factoredTerms(inputs));
  const exponential = indices(base.length).map((k) => steps[SERIES_COUNT * k + EXPONENTIAL] ?? UNBOUNDED);
  return unitProduct(viewPowerSeries(base, inputs.startPower), exponential);
}

/** p·q for q₀ = 1 (EXP of an exact 0): p's own coefficient where q has no other yet, so an exact one stays exact. */
function unitProduct(p: readonly Bounded[], q: readonly Bounded[]): Bounded[] {
  const term = (k: number, j: number): Bounded[] => [p[j] ?? UNBOUNDED, q[k - j] ?? UNBOUNDED];
  return p.map((pk, k) => (q.slice(1, k + 1).every(isExactZero) ? pk : boundedStep({ products: indices(k + 1).map((j) => term(k, j)), divisors: [] })));
}
