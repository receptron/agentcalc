/**
 * f^g for series f and g whose plain route, EXP(g·LN f), passes the largest double on the way to finite coefficients.
 * With m = g₀ a whole number of at most MOST_START_POWER, f^g = f^m · EXP((g − m)·LN f): the exponential then starts at
 * exactly 1, and the terms of order (LN f)² that the plain route sums and cancels are never formed. Five series are
 * built interleaved on the bounded scaled route, step 5k + s for coefficient k of the s-th:
 *   L = LN f, E = (g − m)·L, Q = EXP E, P = f^m, H = P·Q,
 * each step reading the bounds of the ones before it, and only H is taken, where every one of its lost coefficients is
 * vouched for. f and g are taken as exact: the caller admits only exact polynomials at 0. Pure.
 */

import { rangeKeptParts, rounded, exact, type Bounded, type ScaledStep, type ScaledTerms } from "./rangeKeptRecurrence";
import { scaledOf } from "./exact-residual-math";
import type { Series } from "./taylor-series-math";

// Past f² the base power's own recurrence would need recovering too; the small starts cover the issue's shapes.
const MOST_START_POWER = 2;
const SERIES_COUNT = 5;
const [LOG, EXPONENT, EXPONENTIAL, BASE_POWER, ANSWER] = [0, 1, 2, 3, 4];

interface PowerInputs {
  base: Series;
  /** g − m, its start exactly 0. */
  shifted: Series;
  startPower: number;
}

const indices = (length: number): number[] => Array.from({ length }, (_, k) => k);
const at = (series: Series, k: number): number => series[k] ?? 0;

/** The inputs of the factored route, or null where it does not apply: a base starting above 0, an exponent starting at
 *  a whole number of at most MOST_START_POWER and not constant, every coefficient finite. */
function powerInputs(base: Series, exponent: Series): PowerInputs | null {
  const startPower = at(exponent, 0);
  const applies =
    at(base, 0) > 0 &&
    Number.isInteger(startPower) &&
    startPower >= 0 &&
    startPower <= MOST_START_POWER &&
    exponent.some((value, k) => k > 0 && value !== 0) &&
    [...base, ...exponent].every(Number.isFinite);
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
      [BASE_POWER]: () => ({ products: basePowerProducts(base, startPower, k), divisors: [] }),
      [ANSWER]: () => ({ products: indices(k + 1).map((j) => [of(BASE_POWER, j), of(EXPONENTIAL, k - j)]), divisors: [] }),
    };
    return (steps[series] ?? steps[ANSWER])();
  };

/** LN f's step k: ln f₀ within an ulp, then (k f_k − Σ j l_j f_{k−j}) / k / f₀. */
function logStep(base: Series, k: number, log: (j: number) => Bounded): ScaledStep {
  const f0 = at(base, 0);
  if (k === 0) return { products: [[rounded(scaledOf(Math.log(f0)), Number.EPSILON)]], divisors: [] };
  const rest = indices(k - 1).map((i) => [exact(-(i + 1)), log(i + 1), exact(at(base, k - i - 1))]);
  return { products: [[exact(k), exact(at(base, k))], ...rest], divisors: [k, f0] };
}

/** The same five series in plain doubles, interleaved. */
function plainInterleaved({ base, shifted, startPower }: PowerInputs): number[] {
  const length = base.length;
  const sum = (count: number, term: (j: number) => number): number => indices(count).reduce((total, j) => total + term(j), 0);
  const [log, exponent, exponential, basePower, answer]: number[][] = [[], [], [], [], []];
  indices(length).forEach((k) => {
    const f0 = at(base, 0);
    log.push(k === 0 ? Math.log(f0) : (at(base, k) - sum(k - 1, (i) => (i + 1) * at(log, i + 1) * at(base, k - i - 1)) / k) / f0);
    exponent.push(sum(k + 1, (j) => at(shifted, j) * at(log, k - j)));
    exponential.push(k === 0 ? 1 : sum(k, (i) => (i + 1) * at(exponent, i + 1) * at(exponential, k - i - 1)) / k);
    basePower.push(startPower === 0 ? (k === 0 ? 1 : 0) : startPower === 1 ? at(base, k) : sum(k + 1, (j) => at(base, j) * at(base, k - j)));
    answer.push(sum(k + 1, (j) => at(basePower, j) * at(exponential, k - j)));
  });
  return indices(SERIES_COUNT * length).map((step) =>
    at([log, exponent, exponential, basePower, answer][step % SERIES_COUNT] ?? [], Math.floor(step / SERIES_COUNT)),
  );
}

/** f^g by the factored route, each coefficient vouched for to the scaled route's limit; null where the route does not
 *  apply or does not vouch for every coefficient. */
export function recoveredVariablePower(base: Series, exponent: Series): Series | null {
  const inputs = powerInputs(base, exponent);
  if (inputs === null) return null;
  const positions = indices(base.length).map((k) => SERIES_COUNT * k + ANSWER);
  const kept = rangeKeptParts(plainInterleaved(inputs), factoredTerms(inputs), [positions]);
  const answer = positions.map((step) => kept[step] ?? Number.NaN);
  return answer.every(Number.isFinite) ? answer : null;
}
