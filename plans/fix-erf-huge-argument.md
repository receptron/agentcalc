# fix: ERF and ERFC answer #NUM! above half the largest double (#150)

## Problem

`expMinusSquare(x)` in `src/engine/functions/engineering-math.ts` splits x into high + low, so high² is exact, and
answers `e^(−high²) · e^(−low·(2·high + low))`. Above half the largest double, 2·high overflows to ∞. Where the split is
exact, low is 0, the cross term is `e^(0·∞)`, and the answer is NaN. `erf`, `erfc` and every caller of them turn that
NaN into `#NUM!`: `=ERF(1.1235582092889474E+308)` and its ERFC, ERF.PRECISE and ERFC.PRECISE forms, and the
two-argument ERF.

## Scope

- The rule lives in `expMinusSquare`, so the fix goes there and reaches every caller: `erf` (through `erfc` past the
  series), `erfc`, and ERFCX's and DAWSON's uses in `error-function-extras-math.ts`.
- ERFCX at such an x: the numeric `erfcx` moves from NaN to +∞, but the formula already answered `#NUM!` there (it overflows
  below −26.6) and still does. DAWSON's series stops at 6, so it never reaches the split.
- No other function in `src` splits a square this way.

## Fix

When low is 0 the cross term is taken as exactly 1, which is what `exp(−0)` gave wherever 2·high was finite. Every
other input gives the same result bits as before.

## Verification

- Old and new code, run side by side over generated x (ordinary, any magnitude, exact splits, negatives, anything
  up to the largest double), differ only where the old code answered NaN.
- `tests/engine/test_expMinusSquare.ts`, with a printed seed (`EXP_MINUS_SQUARE_SEED`):
  - Above half the largest double, exact splits included: the answer is 0; erf is ±1; erfc is 0 and 2.
  - From 1 to where the result stops being a normal double: within a relative bound of `Math.exp(−x·x)`.
  - The formula forms answer 1, 0, −1 and 2, not `#NUM!`.
- The old code fails the first and third.
