# Integer gcd route: restart where members carry a shared leading factor, and a second coprimality prime (#534)

## Problem

The integer route for `POLYGCD` (#524) runs the subresultant sequence on pairs of at most 61 coefficients. On a
Fibonacci-like pair whose leading coefficients share a long factor L (F₀ = 0, F₁ = 1 + Lx, Fₖ = xFₖ₋₁ + Fₖ₋₂; F₆₀ with
2F₅₉ − F₅₇), every member carries growing powers of L, so the sequence spends far longer than the primitive sequence
the route replaced. A coprime pair of the same kind whose gcd modulo the coprimality prime keeps a factor
(F₀ = 307·2^957, F₁ = 3709 + F₀x) also runs the whole sequence. Answers are unchanged; only time.

## Fix

- `longSharedLead`: the factor the pair's leading coefficients share, where it is at least half as long as their
  longest coefficient. It is looked for once, at the first member of degree 4 or more, by a gcd capped at a fixed number
  of Euclid steps (a pair needing more is treated as sharing nothing long); a pair without it pays that capped gcd and
  no per-member check.
- `withoutSharedPowers`: a member over the powers of the part of that factor its leading and lowest coefficients hold
  (capped gcds), where those powers divide every coefficient and reach half its leading coefficient's length; else
  null. Modulo and division passes only, no content gcd.
- A restart is permitted only at a member of degree 4 or more, as a shorter tail cannot repay it. Shorter sequences
  run as on main.
- Without cofactors, the sequence stops at such a member. `primitiveGcd` starts again from the last member and the
  reduced one, each without its content, except that the pair's own low member is not stripped again (it already is).
  The answer is made primitive at the end. Each restart lowers the degree, so it ends.
- Accepted price on a pair that restarts: at most two content-gcd chains per restart, one per stripped member, the new
  member's seeded with its own leading coefficient. The Euclid steps within a chain are not capped. A cap would run out
  on the issue's own members and leave their leftover content to compound from restart to restart, which undoes the
  fix.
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
