# fix: TAYLOR bounds ATAN and ATANH where a later factor lifts a lost coefficient (part of #737)

## Problem

`ATAN` and `ATANH` are still read as exact: `1E300*ATAN(1+1E-200*x)` to order 2 answers 0 at x², where the true
coefficient is −2.5E−101.

## Design (Codex consultation on #737, the inverse functions)

- `taylor-function-bounds.ts`: `boundedInverseTangent` follows the plain rule. g = 1/(1 ± a²) is the bounded quotient
  of the exact unit series by 1 ± a² (`boundedRadicand(a, 1, sign)`), each of whose coefficients is summed from the input's own
  doubles and rounded once, so 1 − a₀² next to ±1 keeps its size rather than a rounding of a₀² cancelling it away. f_k = (1/k)·Σ j·a_j·g_{k−j} for k ≥ 1, from the worksheet's start `Math.atan` /
  `Math.atanh` with its rounding. A start that is no finite number, or a g whose divisor bound reaches 0, leaves the
  plain series.
- The other inverse functions (`ASIN`, `ACOS`, `ASINH`, `ACOSH`) need a bounded power of a bounded radicand, and
  `powerStep` takes exact base coefficients only. They are left for a design of their own.
- A sixth route generation reads the two beside the earlier five, so a refusal they make stays.
- Out of scope: a call's own internal underflow (#852), nested arguments, the root-based inverse functions and `TANH`.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: a lifted lost coefficient of each, at 0 and away from it; a structural
zero; an equal-call cancellation; the unlifted call; subnormals the bound holds (including ATANH's sign and a subnormal
start); `functionView`'s arity and infinite-start nulls; and the generations.
