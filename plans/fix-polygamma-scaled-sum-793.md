# fix: POLYGAMMA keeps n!·ζ(n + 1, x) where ζ alone underflows (#793)

## Finding

`polygammaBySum` formed (−1)ⁿ⁺¹·n!·ζ(n + 1, x) with ζ first. For large x and order, ζ(n + 1, x) ≈ x⁻ⁿ is below the
doubles while n!·ζ is not, so the answer was 0 or −0 (`POLYGAMMA(140, 201.5)`, `POLYGAMMA(100, 2000)`), and below 0
too, since the reflection takes ψ⁽ⁿ⁾(1 − x) by the same sum. scipy forms it the same way and answers 0.

## Fix

- `scaledHurwitz(s, q)` (zeta-math.ts): ζ(s, q)·qˢ for q > 0, Cephes' sum with every power taken of (q + k)/q
  (`leadingTerms` takes a unit, 1 by default, so the unscaled sum is bit for bit as before).
- `polygammaBySum` takes the scaled form only where x > 0, ζ is below the smallest normal double over machine epsilon
  (so the terms setting its last digits may be subnormal; review round 4) and n! is finite, and applies
  n! once and h = x^(−(n + 1)/2) on each side of the scaled sum, so it does not underflow to zero where the answer is a normal double. Elsewhere the old product stands.
- Out of scope: n > 170, where n! itself overflows before ζ scales it (#NUM! as in scipy); filed as #811.

## Reference

`generate_special_functions_reference.py` gains `POLYGAMMA_UNDERFLOW_FIXED` (both signs of x), appended after the
existing cases so none moves; its Hurwitz sum now sums its direct terms past 0 for a negative q. The regenerated
fixture changes only by the new cases, which keep mpmath's value since scipy answers 0 there.

## Checked

- Old and new side by side over generated (n, x) of both signs: every changed answer is one where ζ(n + 1, x), or
  ζ(n + 1, 1 − x) below 0, was below that cutoff; ZETA, the Hurwitz zeta and DIGAMMA unchanged. Against mpmath's
  polygamma over generated (n, x) with ζ about the cutoff, the scaled sum is within the special functions' tolerance
  where the unscaled one, just above the normal doubles, was not (`POLYGAMMA(39, 70426013.34300704)`).
- Against the generator's Hurwitz sum at 40 digits over generated (n, x) in the scaled region, including half-integers
  below 0, within the special functions' tolerance.
