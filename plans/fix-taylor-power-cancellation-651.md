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
  plain coefficient within 2^−40 of a finite exact coefficient, replacing the others. A coefficient the plain route
  already got right keeps its value bit for bit; an exact one that overflows is no reference, so it stands (`#NUM!`).
- A first draft estimated each step's cancellation instead (Σ|terms| against the sum). Review showed what an estimate
  misses: errors carried through successive mild cancellations, a rounded weight r + 1 multiplied by a cancellation,
  and a comparison whose subnormal terms round to 0 = 0. Checking against the exact series covers each; it costs an
  exact series per power that can form one.
- A start whose power is subnormal, not formed exactly, with a fractional exponent is not covered: neither route is
  exact there. Filed as #740.

## Tests

- `tests/tools/generate_taylor_power_cancellation_reference.py` (mpmath, 1500 digits): the issue's formula and drawn
  powers (whole and fractional) of 15-digit polynomials whose start is tiny beside the rest, written to
  `tests/engine/fixtures/taylor-power-cancellation-reference.json`.
- `tests/engine/test_taylorPowerCancellation.ts`: the fixture; the issue's x⁴; plain values kept or replaced at the
  limit, pinned by equality; review's cases (drift through mild cancellations, a rounded weight, subnormal terms, an
  overflowing exact coefficient); a plain series kept where the exact one differs in its last digits; and generated
  whole powers of positive dyadic polynomials against their exact BigInt expansion.
