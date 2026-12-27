# fix: polygamma keeps its digits for negative x near a half-integer (#777)

## Cause

`polygamma(n, x)` for n ≥ 1 is (−1)ⁿ⁺¹ n! ζ(n + 1, x), and for x < 0 the Hurwitz sum starts with the terms about
x's poles, (x + k)^−(n+1) for the k nearest −x. Near a half-integer the two nearest are about ±2ⁿ⁺¹ and cancel to a
value far below their size, so the sum keeps only the digits their rounding leaves. scipy sums the same way and
loses the same digits; mpmath does not.

## Fix

Below 0, take the reflection ψ⁽ⁿ⁾(x) = (−1)ⁿψ⁽ⁿ⁾(1 − x) − πⁿ⁺¹cot⁽ⁿ⁾(πx). ψ⁽ⁿ⁾(1 − x) is a sum of terms of one
sign, and cot⁽ⁿ⁾ is a polynomial in cot whose terms share one sign (P₀ = c, Pₖ₊₁ = −(1 + c²)Pₖ′), so neither part
cancels; the two parts may partly cancel each other only where ψ⁽ⁿ⁾ itself is near a zero. Where the reflection
is not finite (cot past the doubles near a pole) or n! overflows, the sum stands as before.

## Tests

`tests/tools/generate_special_functions_reference.py` draws POLYGAMMA cases at negative x near a half-integer
from a stream of their own, after the grid; scipy is loose at many of them, so they keep mpmath's value. The
regenerated fixture also moves some existing scipy values by an ulp (this machine's libm).
