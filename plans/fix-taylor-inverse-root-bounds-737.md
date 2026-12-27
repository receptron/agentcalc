# fix: TAYLOR bounds ASIN, ACOS, ASINH and ACOSH where a later factor lifts a lost coefficient (part of #737)

## Problem

The root-based inverse functions are still read as exact: `1E300*ASIN(1E-120*x)` to order 3 answers 0 at x³, where the
true coefficient is about 1.7E−61.

## Design (Codex consultation on #737, posted there)

- Radicand r = c + s·a² (ASIN, ACOS: 1 − a²; ASINH: 1 + a²; ACOSH: a² − 1). Each coefficient's products are exact and
  its sum rounded once, in one `boundedStep` (`boundedRadicand`). Near an endpoint a separately rounded square would
  leave a bound reaching 0. `ATAN` and `ATANH` read the same helper for their 1 ± a².
- Root h = √r from h² = r: h₀ is the scaled square root of r₀'s bound, carrying δ/√v and the root's rounding. Then
  h_k = (r_k − Σ_{0<i<k} h_i·h_{k−i})·(1/h₀)/2, with the reciprocal from `taylor-rational-bounds.ts`.
- Then f_k = q_{k−1}/k, where q is the bounded quotient ±a′/h. f₀ is the worksheet's start (`arcSine`, `arcCosine`,
  `Math.asinh`, `inverseHyperbolicCosine`) within its rounding.
- The route is null where the start is no finite number (outside the domain, or ACOSH's a² overflowing) or r₀'s bound
  reaches 0 (an endpoint). The plain answer stands there.
- `powerStep` is left alone: it takes exact base coefficients.
- A seventh route generation reads the four beside the earlier six, so a refusal they make stays.
- Out of scope: a call's own internal underflow (#852), nested arguments, and `TANH`.

## Tests

In `tests/engine/test_taylorRootInverseUnderflow.ts` (the generations in `test_taylorFunctionUnderflow.ts`):

- Codex's refusals: at 0, away from it, near an endpoint, and where a² passes the doubles.
- Keeps: structural zeros, the unlifted call, subnormals the bound holds (up to x³), and an equal-call cancellation.
- The refusals at an endpoint and outside the domain.
- `functionView`'s nulls; ACOS's sign; a pin that the root's rounding reaches the slope's bound.
- The generations.
