# fix: TAYLOR's TAN, COT, SEC and CSC past the largest double (part of #169)

## Problem

TAN, COT, SEC and CSC are quotients of the sine and cosine series. Where j·a_j or a product of that recurrence passes
the largest double, the quotient is `#NUM!` though its coefficient is finite, and where only the partner the quotient
drops overflows (SEC reads no sine), the quotient can be finite and wrong. Refusing those also refuses some that were
right, such as `1+SEC(0.5+1E154*x-8.9E307*x^2)` outside the exact route, or at the root where the exact route's bound
declines, such as `SEC(0.5+7.74596669241483E153*x-8.76E307*x^2)`; the consult accepted that cost. The exact route runs
only on such an overflow: a quotient of finite partners keeps the plain quotient's rounding, as on main.

## Decision (Codex consult, recorded in the PR)

- Plain rule: both sine and cosine must be finite in full; otherwise `#NUM!`. Elsewhere the plain answer is unchanged.
- Exact route, inside the boundary #299 set for SIN and COS (`RECOVERED_AS_ANSWER`: the whole LAMBDA, at 0, an exact
  polynomial argument): g = TAN or COT solves g′ = σ·a′·(1 + g²) and h = SEC or CSC solves h′ = σ·a′·h·g, worked k!-scaled
  in dyadic BigInts from the worksheet's start values (`exact-tangent-series-math.ts`, pure).
- Each coefficient carries a bound on the error the start's rounding leaves (4ε for TAN's start, 8ε for COT's, SEC's and CSC's, each a reciprocal), carried
  exactly through the products. A coefficient is answered only where the bound is within 2^-40 of itself and neither it
  nor its bound overflows; a rounded start can cancel into a wrong coefficient however exactly the rest is worked.

## Tests

- `test_taylorTangentOverflow.ts`: mpmath references (`tests/tools/generate_taylor_tangent_reference.py`, through sine
  and cosine, a different route), refused cancellation cases, true overflows, poles, the boundary; a fraction oracle
  bit for bit on generated series; the error limit both ways.
- Old against new over generated arguments: every changed answer was `#NUM!` before and follows a sine or cosine step
  past the doubles.
