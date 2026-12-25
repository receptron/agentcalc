# fix: TAYLOR of a power whose Miller recurrence cancels (#651)

## Problem

`powerFromNonzero` works a^r by Miller's recurrence, p_k = Σ_j ((r + 1)·j − k)·a_j·p_(k−j) / (k·a₀). Its weights
carry both signs, so a step can sum terms far larger than their result. In (5·2^−293 + 7·2^111·x + 5·2^−51·x²)^2,
x⁴'s dominant terms are 490·2^171 apart from a residual of 500·2^−395, and the plain answer is 0 where the true one is
25·2^−102. The plain route is not lost (nothing underflows), so the exact route, taken only for a lost series, was
never tried.

## Fix

- Where the exact series can be formed (a start whose power is normal or formed exactly, `startPowerIsExact`, and
  every input finite), `powerFromNonzero` forms it for a series that is not lost too, and `keptOrExact` keeps each
  plain coefficient within 2^−40 of a finite exact coefficient, replacing the others. A lost series still takes the
  exact series throughout. A coefficient the plain route
  already got right keeps its value bit for bit; an exact one that overflows is no reference, so it stands (`#NUM!`).
  The check also corrects a plain series that carries a rounded start without cancelling (a start whose square is
  subnormal, such as 1.125·2^−537, where x's plain coefficient read the rounded p₀).
- A first draft estimated each step's cancellation instead (Σ|terms| against the sum). Review showed what an estimate
  misses: errors carried through successive mild cancellations, a rounded weight r + 1 multiplied by a cancellation,
  and a comparison whose subnormal terms round to 0 = 0. Checking against the exact series covers each; it costs an
  exact series per power that can form one.
- A start whose power is subnormal, not formed exactly, with a fractional exponent is not covered: neither route is
  exact there. Filed as #740.

## Changed answers

The exact series is that of the input doubles. Existing expectations that move: `(SQRT(4+(x+1.5)^2))^2` at 0.97
shows its residual at x³ (the formula's 0 held only before rounding); `(1E-150+2E-8*x-2E134*x^2)^2`'s x² and
`(1+x+1E-18*x^2)^2`'s x⁴ take the exact values; `(1E30+1E-209*x+1E60*x^3)^5` answers 3E−297 at x⁵ where #618 refused
it; `(1+x^25+0.35*x^50)^0.3`'s x⁵⁰ is the residual of the doubles 0.3 and 0.35. Each was checked against the input
doubles' exact expansion (Fractions, or mpmath for the fractional power).

## Tests

- `tests/tools/generate_taylor_power_cancellation_reference.py` (mpmath, 1500 digits): the issue's formula and drawn
  powers (whole and fractional) of 15-digit polynomials whose start is tiny beside the rest, written to
  `tests/engine/fixtures/taylor-power-cancellation-reference.json`.
- `tests/engine/test_taylorPowerCancellation.ts`: the fixture; the issue's x⁴; plain values kept or replaced at the
  limit, pinned by equality; review's cases (drift through mild cancellations, a rounded weight, subnormal terms, an
  overflowing exact coefficient); a plain series kept where the exact one differs in its last digits; and generated
  whole powers of positive dyadic polynomials against their exact BigInt expansion.
