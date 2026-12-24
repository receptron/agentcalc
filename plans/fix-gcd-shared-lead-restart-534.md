# Integer gcd route: restart where members carry a shared leading factor, and a second coprimality prime (#534)

## Problem

The integer route for `POLYGCD` (#524) runs the subresultant sequence on pairs of at most 61 coefficients. On a
Fibonacci-like pair whose leading coefficients share a long factor L (F₀ = 0, F₁ = 1 + Lx, Fₖ = xFₖ₋₁ + Fₖ₋₂; F₆₀ with
2F₅₉ − F₅₇), every member carries growing powers of L, so the sequence spends far longer than the primitive sequence
the route replaced. A coprime pair of the same kind whose gcd modulo the coprimality prime keeps a factor
(F₀ = 307·2^957, F₁ = 3709 + F₀x) also runs the whole sequence. Answers are unchanged; only time.

## Fix

- `longSharedLead`: the factor the pair's leading coefficients share, where it is at least half as long as their
  longest coefficient. It is looked for once, at the first member of degree 2 or more, by a gcd capped at a fixed number
  of Euclid steps (a pair needing more is treated as sharing nothing long); a pair without it pays that capped gcd and
  no per-member check.
- `carriesSharedContent`: whether powers of that factor's part held by a member's leading and lowest coefficients
  divide every coefficient and reach half the leading coefficient's length. Per member it takes two capped gcds with the shared
  factor, then a modulo and a division pass per power found, not a content gcd, which is what made a per-step content check cost more than it saved on dense large-coefficient pairs.
- Without cofactors, the sequence stops at such a member, and `primitiveGcd` starts again from the last member and it,
  each without its content (taken from its leading coefficient on). Each restart lowers the degree, so it ends.
- `integersProvedCoprime` tries a second prime, the next below the first, where the first cannot tell.

The extended gcd keeps its sequence: cofactors cannot be restarted from stripped members.

## Verification

- Old and new `polyGcd` over generated pairs, with and without a common factor and with large coefficients: whole
  answers compared, none differ.
- Timed beside main and the method before #524 on the issue's shapes and on dense, lead-sharing and common-factor
  pairs: both issue shapes are back with the method before #524, and no shape tried is slower than main beyond noise.
  Timing ran on a loaded machine.
- Tests pin both predicates in both directions and the issue's pairs' answers.

## Left open

- No test goes red if the restart is unwired; its effect is time only.
