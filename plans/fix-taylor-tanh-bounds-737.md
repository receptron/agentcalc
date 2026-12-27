# fix: TAYLOR bounds TANH where a later factor lifts a lost coefficient (part of #737)

## Problem

`TANH` is still read as exact: `1E300*TANH(400+x)` to order 1 answers 0 at x. The true coefficient is about 1.5E−47:
the slope sech²(400) lies below the doubles, and the lift brings it back.

## Design (Codex consultation on #737, posted there)

- The recurrence follows `tanhSeries`, interleaved one bounded step per coefficient:
  t_k = (1/k)·Σ j·a_j·u_{k−j}, then u_k = −Σ t_i·t_{k−i}.
- t₀ is `Math.tanh(a₀)` within its rounding.
- u₀ = sech²(a₀) = 4z/(1 + z)², with z = e^{−2|a₀|} taken from EXP's bounded start, so the slope keeps its size
  where it lies below the doubles. At a₀ = 0 it is exactly 1.
- Three shortcuts would be wrong:
  - `1 − tanh²` loses the slope once `TANH` rounds to ±1;
  - the double `exp(log sech²)` converts it too soon;
  - SINH/COSH's bounded pair overflows first.
- The route is null where e^{−2|a₀|} is past EXP's range, or the slope leaves the supported form. A saturated start at
  ordinary sizes is bounded, not refused.
- The longest product has three factors, within `boundedStep`'s limits.
- An eighth route generation reads `TANH` beside the earlier seven, so a refusal they make stays.
- Out of scope: a call's own internal underflow (#852) and nested arguments.

## Tests

In `tests/engine/test_taylorTanhUnderflow.ts` (the generations in `test_taylorFunctionUnderflow.ts`):

- Codex's refusals: at 0, away from it, at saturation of either sign, and with a slope below the doubles.
- Keeps: the unlifted call, structural zeros, subnormals the bound holds (up to x³), and an equal-call cancellation.
- `functionView`: a positive slope at both saturations, and its nulls.
- The generations.
