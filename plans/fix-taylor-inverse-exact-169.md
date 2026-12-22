# fix: TAYLOR's inverse functions work their coefficients exactly where a step in doubles leaves the range (#169, part)

## Problem

ASIN, ACOS, ATAN, ASINH, ACOSH and ATANH take TAYLOR's series as the integral of a′·g(a), with g = (±a² ± 1)^(−1/2) or
1/(1 ± a²). Where a² or a′ passes the largest double, the plain steps answer a false 0 (`ASINH(1E308+1E307*x)`'s
slope, `ATAN(1E308+1E308*x)`'s) or `#NUM!` for a finite coefficient (`ASIN(1E308*x^2)`, `ASINH(1E200+1E199*x)` at
x², `ATAN(1E200+1E305*x)`).

The earlier attempt in `plans/fix-taylor-intermediate-overflow.md` scaled the series and kept g's rounding out of the
bound; review found wrong finite answers and cancellations it could not see. This one rounds nothing before the end.

## Fix

- `exact-inverse-series-math.ts`: R = ±a² ± 1 as an exact series of whole numbers times powers of two; g's
  coefficients are a power's, g_m = g₀·N_m/(m!·R₀^m), with N_m from the power module's recurrence; the integral's
  k-th coefficient is g₀·S_k/(k!·R₀^(k−1)), S_k exact. For ATAN and ATANH g₀ = 1/R₀ and the quotient is rounded once;
  for the roots g₀ = R₀^(−1/2) and the coefficient is rounded as the exact root of its exact square. ACOS negates.
- `taylor-rules.ts`: `inverse` keeps the plain integral wherever a², the factor, the full product a′·g (its last term included, which the integral drops) and the result stay finite, so those
  answers do not change; otherwise, with every input finite, it takes the exact route. The start stays the worksheet
  function's own value, so its errors (ACOSH of a number whose square overflows) are unchanged.
- The dyadic primitives of `exact-power-series-math.ts` are exported for it.

## Left for #169

- Readers of a sine or cosine (TAN, COT, SEC, CSC, products and compositions), and SIN/COS recovery for an argument
  formed by rounded operations or at a point other than 0.
- Variable powers.

## Verification

- `tests/engine/test_taylorInverseOverflow.ts`: fixed cases from `tests/tools/generate_taylor_inverse_reference.py`
  (mpmath through logarithms, a route that shares nothing with the integral), the issue's cases through TAYLOR, a true
  overflow still `#NUM!`, ATAN and ATANH bit for bit against a BigInt-fraction oracle over generated series, and the
  plain answers pinned bit for bit where nothing leaves the doubles.
- Old against new rules over generated series: every changed answer is the exact route's, and only where the old
  path passed through a non-finite value; on ordinary inputs the exact route agrees with the plain one to rounding.
