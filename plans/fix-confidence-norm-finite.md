# fix: CONFIDENCE.NORM answers #NUM! where its margin is finite (#303)

## Problem

`CONFIDENCE.NORM` (and its alias `CONFIDENCE`) computed `z(alpha/2) · sd / √n` in that order, so:

- the product `z · sd` overflows for an sd near the largest double although the margin, divided by √n, is finite
  (`=CONFIDENCE.NORM(0.05,1E308,100)` was `#NUM!`);
- `alpha / 2` rounds a subnormal alpha whose last bit is odd: the smallest double halves to 0 (`#NUM!`), and any other
  such alpha's quantile is taken at a neighbouring probability.

## Fix

A pure file, `src/engine/functions/normal-margin-math.ts`:

- `upperHalfCritical(alpha)`: the z with P(Z > z) = alpha / 2. Where halving alpha is exact it is
  `normalUpperQuantile(alpha / 2)` as before; where it rounds, it is `−normalQuantileOfLog` of the exact half's log:
  the rounded half's log plus `log1p` of the half unit it lost (`alpha − 2·half`, exact), and `ln alpha − ln 2` for the
  smallest double, whose half is 0. A plain `ln alpha − ln 2` everywhere would add a rounding that makes an alpha with
  many units slightly worse than the rounded half it replaces.
- `marginOverSize(reach, sd, size)`: `reach(sd) / √size`, and `reach(sd / √size)` only where the first product is
  not finite. `CONFIDENCE.T`'s existing rule is the same shape, so it moves onto this helper too.

`CONFIDENCE.NORM` routes through both; the argument checks stay where they are.

## Scope

Fixed: `CONFIDENCE.NORM` / `CONFIDENCE`. `CONFIDENCE.T` only changes where its margin helper lives.

Left: `NORM.INV`'s `mean + sd · z` overflows where the answer is finite (a large mean of the opposite sign);
it is a different function and rule. Level-based intervals (`(1 − level) / 2`) never halve a subnormal.

## Limits

- Overflow edge: the decision between a finite margin and `#NUM!` is only as exact as the critical value, which
  carries an error of its own of up to a few dozen units at some alphas. Within a few dozen units of the largest double the answer may be `#NUM!` or one of the
  largest doubles either way, as the plain product already was at n = 1. A correctly rounded decision would need a
  correctly rounded critical value; not built.
- A few subnormal alphas whose half rounds land one unit from the nearest double on the far side of it, where main's
  rounded half landed on it. Against mpmath the new answer is never more than one unit from the nearest double; most
  such alphas improve, and main's were off by far more for alphas of few units.

## Verification

- Differential: main's `confidenceNorm` and `confidenceT` copied into a scratch harness, run beside the new code over
  generated alpha (ordinary, tiny normal, subnormal), sd (tiny to huge) and n (1 to huge), compared with `Object.is`;
  every changed answer must be one main answered `#NUM!` (or infinite), or a subnormal alpha whose halving rounded,
  checked against mpmath.
- References from mpmath in `tests/tools/generate_inverse_subnormal_target_reference.py`.
- Tests: both issue formulas, the boundary where the product just overflows, subnormal alphas whose half is exact, rounds
  down and rounds up, the overflow edge and the one-unit limit pinned at what the engine gives, the error cases
  unchanged, and unit tests of the pure functions. The suite fails when any one part of the fix is reverted in full.
