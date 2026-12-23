# fix: INTEG.TEXT at a removable singularity of the body (#405)

## Problem

The ratio reader works in exact rational arithmetic, so a divisor's zero can cancel (`x/x` reads as 1, `0/x + x` as
x²/x, `x^0` as 1). A text built from that reading has a value where the body is `#DIV/0!` or `#NUM!`.

## Decision (Codex consult, recorded in the PR)

Decline such a reading rather than write the divisor back into the text (B(i)):

- Each part carries a restriction: the monic polynomials of every divisor's top and of every base raised to a whole
  power from 0 down inside it (`symbolic-ratio-restriction.ts`, pure). A ratio keeps it where each one's zeros all lie
  in the reduced divisor, tested by taking shared factors out, so no square-free form is worked out. A divisor or base
  past `MAX_FRACTION_DEGREE`, or more than that many distinct divisors and bases, declines the part.
- A ratio is kept only where that is PROVED within bounded work (`rational-coprime-math.ts`, pure): each gcd is settled
  modulo a prime first, where a constant gcd proves coprimality, and otherwise by the exact remainders while their
  coefficients stay within `MAX_REMAINDER_BITS` and a budget shared by every check of one call lasts
  (`MAX_REMAINDER_WORK`), both checked at every shift of the long division, which is charged the bits it rewrites; past either the check is inconclusive and the part declines. This replaced patching the cost
  case by case (review rounds 1–4). A constant or polynomial reader rejects a nonconstant divisor before any proof.
- A declined reading still takes one of the antiderivative's `MAX_FRACTION_RATIOS` partial-fraction slots
  (`symbolic-ratio-slots.ts`, pure) where it is read. The rule kept is main's: at most that many partial-fraction
  attempts per call. Which ratios reach them can differ from main's, since a refused split does not visit its children
  and a declined reading never fails its denominator; a single costly ratio is costly on main too (review round 7).
- The rules read a part as a ratio or polynomial only where the ratio's reduced divisor has every zero of the
  restriction. Any nonconstant leftover declines, a factor with no real zero included: the engine's rounded divisor can
  be 0 where the exact one has no real zero (`((x-1)^2+1000*x+1E-14-1000*x)` at 1).
- #246's zero-part detection keeps the unrestricted reading, so a sum holding a part that is 0 wherever it has a value
  falls back to the sum rule where its whole reading is declined and keeps that part as written (`0/x + 1/2*x^2`;
  `0/x + 1/x` keeps the zero whole and is `LN(ABS(x))`); its other terms are then integrated one by one, so terms that cancel in doubles (`0/x + 1E14 + x^2 - 1E14`) can lose a small one. A sum read as one ratio and
  declined is split where its terms' reduced divisors share no zero, or where its ratio keeps the shared ones; so
  `1/x + x - 1/x` is `#N/A` rather than `LN - LN`, which loses the small terms and is an error where the engine's
  rounded divisor is not 0, while `0/x^31 + x`, `1/x^16 + 1/x^17` and `1/x^16 + 1/(x+1)^16` split as on main. A sum not
  read as one ratio (`1/x + EXP(x) - 1/x`) splits as on main.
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
