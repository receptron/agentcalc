# fix: INTEGRATE sums a finite range by QUADPACK's 21-point rule (#559)

## Problem

`test_symbolicIntegral`'s generated bodies failed for `INTEG_SEED=2738`. The antiderivative was right (F' = f held, and
each term's F(b) − F(a) matched); `INTEGRATE` of the whole sum was the side off, outside its own tolerance and its
own error estimate. mpmath and scipy's `quad` agree with the antiderivative.

## Root cause

`lambda-quadrature-math.ts` says it integrates as scipy's `quad`, but summed every piece by the 15-point Kronrod rule.
`quad` on a finite range is QAGS, which uses QK21; only QAGI (an infinite limit) uses the 15-point rule. QUADPACK's
error estimate is a heuristic, and the 15-point rule's estimate on the issue's integrand claimed the tolerance on a
value that missed it.

## Fix

- A `KronrodRule` (nodes, Kronrod weights, each node's Gauss weight, the order QUADPACK adds the node pairs in) is
  threaded through the piece functions. A finite range uses QK21, a mapped infinite range QK15.
- Each piece's sums are added in QUADPACK's order (centre first; QK21's Gauss pairs, then the rest; QK15I's from the
  ends inward; the spread from the ends inward), so a one-piece answer matches `quad` bit for bit where the integrand's
  values do.
- A pair of samples whose sum alone would pass the largest double is weighted one by one, as the earlier sum by point
  did, so `1E+308*x*x` over [−1, 1] keeps its value.
- A sample on a mapped infinite range is divided by t twice, as QK15I divides it, not by t² once.
- `INTEGRATE2` integrates through the same function, as scipy's `dblquad` calls `quad`. Its budget of evaluations is
  doubled: the 21-point rule at both levels needs about twice the samples on an edge singularity such as √(xy).

## Tests

- `generate_lambda_calculus_reference.py` adds the issue's integrand and `x^30`, and records how many pieces `quad`
  summed. Where `quad` sums one piece, the engine's error estimate must be `quad`'s abserr to rounding, which pins the
  rule. The issue's integrand fails the existing "within the two error estimates" check under the 15-point rule.
- The interval-budget test counts the 21 points of a finite piece.
- Integrands whose samples round alike in both (polynomials, a rational one on [0, ∞)) answer `quad`'s double.
- `1E+308*x*x` over [−1, 1] is finite and over [−2, 2] `#NUM!`; `√(xy)` and `√x + √y` settle within `INTEGRATE2`'s
  budget.
