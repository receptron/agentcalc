# fix: TAYLOR of EXP whose start is below the normal doubles (#582)

## Finding

`expSeries` took the scaled route only where `Math.exp(a₀)` was a normal double, and otherwise ran the plain
recurrence e_k = (1/k) Σ j·a_j·e_{k−j}, which multiplies every coefficient by e^(a₀). Below the normal doubles that
start keeps few digits (a subnormal) or none (0), so a representable coefficient came out 0 or wrong in most of its
digits, and a later step could overflow to `#NUM!`. A variable power, EXP(g·LN f), inherits it.

## Fix

Settled with Codex before implementing (the exchange is on the PR): only TAYLOR's answer is recovered, as
`recoveredAnswer` recovers only the root call. `expSeries` is unchanged, so a series another node reads keeps the plain
coefficients and the pinned `#NUM!` of a later division or difference stands: a coefficient below the doubles keeps few
digits, which those would lift.

Where the root is `EXP(p)`, or `f^g` / `POWER(f, g)` with g not constant (EXP(g·LN f)), of exact polynomials expanded
at 0, and e^(a₀) is below the normal doubles, `underflowedExpSeries` runs the bounded scaled route (`expTerms`, e^(a₀)
as `scaledExpOfNegative`) and takes the whole series, each coefficient rounded once, where the route vouches for every
coefficient (`scaledRecurrence`); otherwise the plain answer stands. This runs whatever the plain answer, since its
symptom is a finite series of wrong zeros. A start past what the exact reduction holds (an exact 0 from
`scaledExpOfNegative`) stays plain.

## Tests

- mpmath references (tests/tools/generate_taylor_exp_underflow_reference.py): the issue's formulas, a subnormal start,
  a start whose coefficients are all below the doubles, and the variable power.
- `EXP(-1454+1E308*x^2)`, pinned `#NUM!` before, now answers its subnormal x² (mpmath).
- Generated: EXP of a series with its start shifted q·ln 2 below the doubles equals 2^−q times the series shifted back.
