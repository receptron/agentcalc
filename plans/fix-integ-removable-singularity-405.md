# fix: INTEG.TEXT at a removable singularity of the body (#405)

## Problem

The ratio reader works in exact rational arithmetic, so a divisor's zero can cancel (`x/x` reads as 1, `0/x + x` as
x²/x, `x^0` as 1). A text built from that reading has a value where the body is `#DIV/0!` or `#NUM!`.

## Decision (Codex consult, recorded in the PR)

Decline such a reading rather than write the divisor back into the text (B(i)):

- Each part carries a restriction: the monic polynomials of every divisor's top and of every base raised to a whole
  power from 0 down inside it (`symbolic-ratio-restriction.ts`, pure). A ratio keeps it where each one's zeros all lie
  in the reduced divisor, tested by taking shared factors out, so no square-free form is worked out. A divisor past
  `MAX_FRACTION_DEGREE` is declined before any greatest common divisor, and each gcd is settled modulo a prime first
  (`rational-coprime-math.ts`, pure): coprime there proves coprime, so the exact remainders run only on a real common
  factor, whose coefficients the reader's limit keeps small.
- The rules read a part as a ratio or polynomial only where the ratio's reduced divisor has every zero of the
  restriction. Any nonconstant leftover declines, a factor with no real zero included: the engine's rounded divisor can
  be 0 where the exact one has no real zero (`((x-1)^2+1000*x+1E-14-1000*x)` at 1).
- #246's zero-part detection keeps the unrestricted reading, so a sum holding a part that is 0 wherever it has a value
  falls to the sum rule and keeps that part as written (`0/x + 1/2*x^2`). A sum whose ratio was declined is split
  where its terms' reduced divisors share no zero, or where its ratio keeps the shared ones; so `1/x + x - 1/x` is
  `#N/A` rather than `LN - LN`, which loses the small terms and is an error where the engine's rounded divisor is not
  0, while `0/x^31 + x` and `1/x^16 + 1/(x+1)^16` split as on main.
- The text keeps the exact zeros, not their evaluation in doubles: a part the body or the text rounds to 0 or away from
  it (`(x+1-1)^0/x` at `1E-17`, `(x-0.29)^0/(x-0.29)` at 0.29) and the reciprocal SQRT rule (`x/SQRT(x^2)` →
  `SQRT(x^2)`) are as on main.
- `powerRule` declines u⁰; the substitution rule declines a divisor g^e for a whole e from 0 down.

## Tests

- `test_symbolicRatioRestriction.ts`: the pure helpers, normal and abnormal inputs.
- `test_symbolicIntegralRemovable.ts`: declined bodies, kept bodies with matching definedness, generated ratios with a
  cancelled factor (seeded).
- Updated pins in `test_symbolicIntegral.ts` and `test_symbolicIntegralCancellation.ts`; the generated ratios expect
  `#N/A` exactly where the reduced divisor loses a distinct zero of a drawn factor, and `x^0` is no longer drawn.
