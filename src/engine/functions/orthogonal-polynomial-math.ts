/**
 * HERMITE, LAGUERRE, CHEBYSHEVT, CHEBYSHEVU, GEGENBAUER and JACOBIP's numerics: the classical orthogonal
 * polynomials of a whole degree n (scipy.special.eval_hermite, eval_genlaguerre, eval_chebyt, eval_chebyu,
 * eval_gegenbauer and eval_jacobi), each by its three-term recurrence in the degree (DLMF 18.9.1–18.9.2,
 * Table 18.9.1; A&S 22.7), Chebyshev's from a high degree by its closed form (DLMF 18.5.1–18.5.2). NaN for a fractional or negative degree, a degree past MAX_DEGREE, or a parameter
 * outside the range where the family is orthogonal (α > −1 for Laguerre and Jacobi's α and β, α > −1/2 for
 * Gegenbauer) or past MAX_PARAMETER. Pure.
 */

import { twoSum } from "./double-double-math";

export const MAX_DEGREE = 1_000_000;
// Past this the recurrence's coefficients are large beside the answer, which they leave in the digits rounded away.
export const MAX_PARAMETER = 1_000_000;
// The recurrence is linear, so Pₖ and Pₖ₋₁ are scaled down together by 2^RESCALE_BITS whenever Pₖ passes
// RESCALE_ABOVE: an intermediate degree that would overflow no longer stops a later one that does not, and
// the scaled values stay high enough that a much smaller Pₖ₋₁ keeps its digits rather than going subnormal.
const RESCALE_BITS = 600;
const RESCALE_ABOVE = 2 ** 900;
const RESCALE = 2 ** RESCALE_BITS;
// Likewise both are scaled up when Pₖ falls below RESCALE_BELOW and Pₖ₋₁ leaves room, so a small Pₖ does not go subnormal.
const RESCALE_BELOW = 2 ** -300;
const ROOM_BELOW = 2 ** 300;

/** value · 2^(RESCALE_BITS · times), overflowing to ±∞ or underflowing, and staying 0 at 0. */
function rescaled(value: number, times: number): number {
  const state = { value, times };
  const step = times > 0 ? RESCALE : 1 / RESCALE;
  while (state.times !== 0 && state.value !== 0 && Number.isFinite(state.value))
    [state.value, state.times] = [state.value * step, state.times - Math.sign(state.times)];
  return state.value;
}

interface RecurrenceState {
  previous: number;
  current: number;
  times: number;
}

/** Pₖ and Pₖ₋₁ scaled together by 2^∓RESCALE_BITS when Pₖ passes RESCALE_ABOVE or falls below RESCALE_BELOW. */
function rebalanced(state: RecurrenceState): RecurrenceState {
  const { previous, current, times } = state;
  if (Math.abs(current) > RESCALE_ABOVE) return { previous: previous / RESCALE, current: current / RESCALE, times: times + 1 };
  const small = current !== 0 && Math.abs(current) < RESCALE_BELOW && Math.abs(previous) < ROOM_BELOW;
  return small ? { previous: previous * RESCALE, current: current * RESCALE, times: times - 1 } : state;
}

type Step = (k: number, current: number, previous: number) => number;

/** One step of the recurrence from a rebalanced state; a step that overflows from finite values is taken again
 *  with both scaled down, so that a scaling up (or a large x) cannot end a recurrence whose answer fits. */
function stepped(k: number, state: RecurrenceState, next: Step): RecurrenceState {
  const { previous, current, times } = rebalanced(state);
  const following = next(k, current, previous);
  if (Number.isFinite(following) || !Number.isFinite(current)) return { previous: current, current: following, times };
  const [lowered, loweredPrevious] = [current / RESCALE, previous / RESCALE];
  return { previous: lowered, current: next(k, lowered, loweredPrevious), times: times + 1 };
}

/** P₀ = 1, P₁ = `first`, and Pₖ₊₁ = next(k, Pₖ, Pₖ₋₁) up to Pₙ; NaN for a degree outside 0 … MAX_DEGREE. */
function byRecurrence(n: number, first: number, next: Step): number {
  if (!Number.isInteger(n) || n < 0 || n > MAX_DEGREE) return Number.NaN;
  const state = { scaled: { previous: 1, current: first, times: 0 } };
  for (let k = 1; k < n && Number.isFinite(state.scaled.current); k += 1) state.scaled = stepped(k, state.scaled, next);
  if (n === 0) return Number.isNaN(first) ? Number.NaN : 1;
  return rescaled(state.scaled.current, state.scaled.times);
}

/** a·b·c, 0 when any is 0, the largest factor met by the smallest first so that no partial product leaves the range the whole is in. */
function productOfThree(a: number, b: number, c: number): number {
  if (a === 0 || b === 0 || c === 0) return 0;
  const [smallest = 0, middle = 0, largest = 0] = [a, b, c].toSorted((p, q) => Math.abs(p) - Math.abs(q));
  return smallest * largest * middle;
}

/** a + b + c with the rounding of the first sum carried into the second, so that two of them cancelling leaves the third whole. */
function sumOfThree(a: number, b: number, c: number): number {
  const [partial, partialError] = twoSum(a, b);
  const [total, totalError] = twoSum(partial, c);
  return total + (partialError + totalError);
}

/** The physicists' Hermite polynomial Hₙ(x): Hₖ₊₁ = 2xHₖ − 2kHₖ₋₁. */
export const hermite = (n: number, x: number): number => byRecurrence(n, 2 * x, (k, current, previous) => productOfThree(2, x, current) - 2 * k * previous);

/** The generalized Laguerre polynomial Lₙ^(α)(x), α > −1: (k + 1)Lₖ₊₁ = (2k + 1 + α − x)Lₖ − (k + α)Lₖ₋₁. */
export const laguerre = (n: number, x: number, alpha: number): number =>
  alpha > -1 && alpha <= MAX_PARAMETER
    ? byRecurrence(
        n,
        sumOfThree(1, alpha, -x),
        (k, current, previous) => (sumOfThree(2 * k + 1, alpha, -x) / (k + 1)) * current - ((k + alpha) / (k + 1)) * previous,
      )
    : Number.NaN;

// From this degree Tₙ and Uₙ come from their closed forms, whose rounding grows as n·acosh|x| where the
// recurrence's grows as n² near |x| = 1; every finite Tₙ this high has acosh|x| below 1, and below it the
// recurrence is exact on more inputs (a short decimal x).
const CLOSED_FORM_FROM = 1000;

const isClosedFormDegree = (n: number): boolean => Number.isInteger(n) && n >= CLOSED_FORM_FROM && n <= MAX_DEGREE;
const parity = (n: number, x: number): number => (x < 0 && n % 2 === 1 ? -1 : 1);
// Tₙ(0) = Uₙ(0) = cos(nπ/2) exactly, which the closed forms' rounded angles miss: 0 for odd n, else (−1)^(n/2).
const atZero = (n: number): number => (n % 2 === 1 ? 0 : (-1) ** (n / 2));

/** Tₙ(x) = cos nθ at x = cos θ, cosh nt at |x| = cosh t (DLMF 18.5.1), on |x| with Tₙ(−x) = (−1)ⁿTₙ(x). */
function chebyshevTClosed(n: number, x: number): number {
  if (x === 0) return atZero(n);
  const magnitude = Math.abs(x);
  return parity(n, x) * (magnitude <= 1 ? Math.cos(n * Math.acos(magnitude)) : Math.cosh(n * Math.acosh(magnitude)));
}

/** Uₙ(x) = sin (n + 1)θ / sin θ at x = cos θ (DLMF 18.5.2), and e^(nt)·(1 − e^(−2(n+1)t))/(1 − e^(−2t)) at |x| = cosh t,
 *  the sinh ratio written so that its numerator does not overflow before the quotient. */
function chebyshevUClosed(n: number, x: number): number {
  if (x === 0) return atZero(n);
  const magnitude = Math.abs(x);
  if (magnitude === 1) return parity(n, x) * (n + 1);
  if (magnitude < 1) {
    const theta = Math.acos(magnitude);
    return (parity(n, x) * Math.sin((n + 1) * theta)) / Math.sin(theta);
  }
  const t = Math.acosh(magnitude);
  return parity(n, x) * Math.exp(n * t) * (Math.expm1(-2 * (n + 1) * t) / Math.expm1(-2 * t));
}

/** The Chebyshev polynomial of the first kind Tₙ(x): Tₖ₊₁ = 2xTₖ − Tₖ₋₁, or its closed form for a high degree. */
export const chebyshevT = (n: number, x: number): number =>
  isClosedFormDegree(n) ? chebyshevTClosed(n, x) : byRecurrence(n, x, (_, current, previous) => productOfThree(2, x, current) - previous);

/** The Chebyshev polynomial of the second kind Uₙ(x): Uₖ₊₁ = 2xUₖ − Uₖ₋₁, U₁ = 2x, or its closed form for a high degree. */
export const chebyshevU = (n: number, x: number): number =>
  isClosedFormDegree(n) ? chebyshevUClosed(n, x) : byRecurrence(n, 2 * x, (_, current, previous) => productOfThree(2, x, current) - previous);

/** The Gegenbauer polynomial Cₙ^(α)(x), α > −1/2: (k + 1)Cₖ₊₁ = 2(k + α)xCₖ − (k − 1 + 2α)Cₖ₋₁, k − 1 taken
 *  first so that a small α is not lost at k = 1. */
export const gegenbauer = (n: number, alpha: number, x: number): number =>
  alpha > -0.5 && alpha <= MAX_PARAMETER
    ? byRecurrence(
        n,
        2 * alpha * x,
        (k, current, previous) => productOfThree((2 * (k + alpha)) / (k + 1), x, current) - ((k - 1 + 2 * alpha) / (k + 1)) * previous,
      )
    : Number.NaN;

/** Pₖ₊₁ of Jacobi's recurrence (A&S 22.7.1) from Pₖ and Pₖ₋₁, each coefficient a product of bounded ratios, and
 *  α + β + 2 taken as (α + 1) + (β + 1) so that it keeps its digits as α and β near −1. */
function jacobiStep(alpha: number, beta: number, x: number): (k: number, current: number, previous: number) => number {
  const shifted = alpha + 1 + (beta + 1);
  const skew = (alpha - beta) * (alpha + beta);
  return (k, current, previous) => {
    const twoK = 2 * (k - 1) + shifted;
    const top = k - 1 + shifted;
    const middle = ((twoK + 1) / (2 * (k + 1))) * (((twoK + 2) / top) * x + skew / twoK / top);
    const last = ((k + alpha) / (k + 1)) * ((k + beta) / top) * ((twoK + 2) / twoK);
    return middle * current - last * previous;
  };
}

const isJacobiParameter = (value: number): boolean => value > -1 && value <= MAX_PARAMETER;

/** The Jacobi polynomial Pₙ^(α,β)(x), α, β > −1; P₁ = ((α + 1) + (β + 1))/2·x + (α − β)/2, which keeps a small x
 *  and α, β near −1. */
export const jacobi = (n: number, alpha: number, beta: number, x: number): number =>
  isJacobiParameter(alpha) && isJacobiParameter(beta)
    ? byRecurrence(n, ((alpha + 1 + (beta + 1)) / 2) * x + (alpha - beta) / 2, jacobiStep(alpha, beta, x))
    : Number.NaN;
