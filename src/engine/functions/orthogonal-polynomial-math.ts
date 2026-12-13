/**
 * HERMITE, LAGUERRE, CHEBYSHEVT, CHEBYSHEVU, GEGENBAUER and JACOBIP's numerics: the classical orthogonal
 * polynomials of a whole degree n (scipy.special.eval_hermite, eval_genlaguerre, eval_chebyt, eval_chebyu,
 * eval_gegenbauer and eval_jacobi), each by its three-term recurrence in the degree (DLMF 18.9.1–18.9.2,
 * Table 18.9.1; A&S 22.7). NaN for a fractional or negative degree, a degree past MAX_DEGREE, or a parameter
 * outside the range where the family is orthogonal (α > −1 for Laguerre and Jacobi's α and β, α > −1/2 for
 * Gegenbauer). Pure.
 */

export const MAX_DEGREE = 1_000_000;
// The recurrence is linear, so Pₖ and Pₖ₋₁ are scaled down together by 2^RESCALE_BITS whenever Pₖ passes
// 2^RESCALE_BITS: an intermediate degree that would overflow no longer stops a later one that does not.
const RESCALE_BITS = 300;
const RESCALE = 2 ** RESCALE_BITS;

/** value · 2^(RESCALE_BITS · times), overflowing to ±∞ and staying 0 at 0. */
function rescaled(value: number, times: number): number {
  const state = { value, times };
  while (state.times > 0 && state.value !== 0 && Number.isFinite(state.value)) [state.value, state.times] = [state.value * RESCALE, state.times - 1];
  return state.value;
}

/** P₀ = 1, P₁ = `first`, and Pₖ₊₁ = next(k, Pₖ, Pₖ₋₁) up to Pₙ; NaN for a degree outside 0 … MAX_DEGREE. */
function byRecurrence(n: number, first: number, next: (k: number, current: number, previous: number) => number): number {
  if (!Number.isInteger(n) || n < 0 || n > MAX_DEGREE) return Number.NaN;
  const state = { previous: 1, current: first, times: 0 };
  for (let k = 1; k < n && Number.isFinite(state.current); k += 1) {
    if (Math.abs(state.current) > RESCALE) [state.current, state.previous, state.times] = [state.current / RESCALE, state.previous / RESCALE, state.times + 1];
    const following = next(k, state.current, state.previous);
    state.previous = state.current;
    state.current = following;
  }
  return n === 0 ? 1 : rescaled(state.current, state.times);
}

/** The physicists' Hermite polynomial Hₙ(x): Hₖ₊₁ = 2xHₖ − 2kHₖ₋₁. */
export const hermite = (n: number, x: number): number => byRecurrence(n, 2 * x, (k, current, previous) => 2 * x * current - 2 * k * previous);

/** The generalized Laguerre polynomial Lₙ^(α)(x), α > −1: (k + 1)Lₖ₊₁ = (2k + 1 + α − x)Lₖ − (k + α)Lₖ₋₁. */
export const laguerre = (n: number, x: number, alpha: number): number =>
  alpha > -1
    ? byRecurrence(n, 1 + alpha - x, (k, current, previous) => ((2 * k + 1 + alpha - x) / (k + 1)) * current - ((k + alpha) / (k + 1)) * previous)
    : Number.NaN;

/** The Chebyshev polynomial of the first kind Tₙ(x): Tₖ₊₁ = 2xTₖ − Tₖ₋₁. */
export const chebyshevT = (n: number, x: number): number => byRecurrence(n, x, (_, current, previous) => 2 * x * current - previous);

/** The Chebyshev polynomial of the second kind Uₙ(x): Uₖ₊₁ = 2xUₖ − Uₖ₋₁, U₁ = 2x. */
export const chebyshevU = (n: number, x: number): number => byRecurrence(n, 2 * x, (_, current, previous) => 2 * x * current - previous);

/** The Gegenbauer polynomial Cₙ^(α)(x), α > −1/2: (k + 1)Cₖ₊₁ = 2(k + α)xCₖ − (k − 1 + 2α)Cₖ₋₁, k − 1 taken
 *  first so that a small α is not lost at k = 1. */
export const gegenbauer = (n: number, alpha: number, x: number): number =>
  alpha > -0.5
    ? byRecurrence(n, 2 * alpha * x, (k, current, previous) => ((2 * (k + alpha)) / (k + 1)) * x * current - ((k - 1 + 2 * alpha) / (k + 1)) * previous)
    : Number.NaN;

/** Pₖ₊₁ of Jacobi's recurrence (A&S 22.7.1) from Pₖ and Pₖ₋₁. */
function jacobiStep(alpha: number, beta: number, x: number): (k: number, current: number, previous: number) => number {
  const sum = alpha + beta;
  return (k, current, previous) => {
    const twoK = 2 * k + sum;
    const lead = 2 * (k + 1) * (k + sum + 1) * twoK;
    const middle = (twoK + 1) * ((twoK + 2) * twoK * x + (alpha - beta) * sum);
    const last = 2 * (k + alpha) * (k + beta) * (twoK + 2);
    return (middle / lead) * current - (last / lead) * previous;
  };
}

/** The Jacobi polynomial Pₙ^(α,β)(x), α, β > −1; P₁ = ((α + β + 2)x + α − β)/2, which keeps a small x. */
export const jacobi = (n: number, alpha: number, beta: number, x: number): number =>
  alpha > -1 && beta > -1 ? byRecurrence(n, ((alpha + beta + 2) * x + (alpha - beta)) / 2, jacobiStep(alpha, beta, x)) : Number.NaN;
