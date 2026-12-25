# feat: INTEG.TEXT over a power of a binomial past quadratic (part of #555)

## Problem

INTEG.TEXT writes p/(a·xⁿ + b) for 3 ≤ n ≤ 30 through the binomial's roots, but only to the power 1: a partial
fraction over (a·xⁿ + b)ᵐ, m ≥ 2, or a reduced denominator that is such a power, answers `#N/A`.

## Approach

Hermite's reduction (`hermite-reduction-math.ts`, pure, exact): with s·D + t·D′ = 1 (D squarefree), T = p·t mod D and
S = (p − T·D′)/D, ∫p/Dᵐ = −T/((m − 1)Dᵐ⁻¹) + ∫(S + T′/(m − 1))/Dᵐ⁻¹, repeated down to the power 1. The rational part
is written as Nₖ/Dᵏ; the ∫r/D left is the existing binomial rule.

- A last pass, `binomialPowers`, after fallback: fallback plus the two hooks below, with its own ratio slots sharing the
  one cap, run only where every earlier pass failed. In fallback itself the hooks changed earlier answers, since a sum is
  tried as one ratio before term by term.
- `partialFractionTerm`: an `APART` term over a binomial to a power above 1 goes through `binomialPowerText`.
- The whole-ratio fallback: a reduced denominator c·Bᵐ (B = D/gcd(D, D′), checked by expanding back) goes through
  `binomialPowerRatioText`. A reducible binomial such as x⁷ + 1 is split by `APART` into parts that are not
  binomials, so only this route reaches it, as for the power 1.

## Out of scope

A general irreducible base past quadratic (`1/(x^5 + x + 3)`, numeric roots, a RootSum-like form) stays `#N/A`; it
needs a decision on how roots without a closed form are written. #555 stays open for it.

## Tests

- `tests/engine/test_hermiteReduction.ts`: over generated p, squarefree D and m, the rational part and remainder
  differentiate back to p/Dᵐ exactly; the declined inputs.
- `tests/engine/test_symbolicIntegralBinomial.ts`: F′ = f and INTEGRATE over generated binomial powers; the text's head
  for `1/(x^3 + 2)^2`; a mixed denominator.
