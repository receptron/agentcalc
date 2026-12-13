/**
 * scipy.special's boxcox1p, inv_boxcox and inv_boxcox1p, with the same cut-offs for a λ (or λx)
 * so small that the power form would lose every digit, which genpareto's CDF and quantile are built on.
 */

/** Below this |λ| the transform is its λ → 0 limit, the logarithm. */
const TINY_LAMBDA = 1e-19;
/** inv_boxcox1p answers x itself where |λx| is below this. */
const TINY_PRODUCT = 1e-154;
/** boxcox1p answers log1p(x) where |log1p(x)| is below this (and |λ| below HUGE_LAMBDA). */
const TINY_LOG = 1e-289;
const HUGE_LAMBDA = 1e273;

/** ((1 + x)^λ − 1) / λ, log1p x at λ = 0. */
export function boxcox1p(x: number, lambda: number): number {
  const logged = Math.log1p(x);
  if (Math.abs(lambda) < TINY_LAMBDA || (Math.abs(logged) < TINY_LOG && Math.abs(lambda) < HUGE_LAMBDA)) return logged;
  return Math.expm1(lambda * logged) / lambda;
}

/** boxcox's inverse: (1 + λy)^(1/λ), e^y at λ = 0. */
export const inverseBoxcox = (y: number, lambda: number): number => (lambda === 0 ? Math.exp(y) : Math.exp(Math.log1p(lambda * y) / lambda));

/** boxcox1p's inverse: (1 + λy)^(1/λ) − 1, expm1 y at λ = 0. */
export function inverseBoxcox1p(y: number, lambda: number): number {
  if (lambda === 0) return Math.expm1(y);
  return Math.abs(lambda * y) < TINY_PRODUCT ? y : Math.expm1(Math.log1p(lambda * y) / lambda);
}
