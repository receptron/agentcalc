# Fix: BAYES.NORMAL's interval scale underflows or overflows as a double (#304, in part)

## Problem

`normalPosterior` takes the interval's half-width as the t critical value times √(βn/(αn·κn)), with the ratio and
its denominator formed as doubles. Where αn·κn overflows, underflows or falls among the subnormal doubles, or the
ratio does, the scale is 0, infinite or short of digits while the half-width itself is a double:

- the ratio underflows to 0 and the interval collapses to zero width (the issue's formula, and a two-degree case such
  as `=BAYES.NORMAL(A1:A2,0,1E100,0.5,1E-300,0.95)` over blanks);
- αn·κn overflows to Infinity, which also leaves a zero-width interval;
- αn·κn underflows, or the ratio overflows, and the call answers `#NUM!`;
- αn·κn or the ratio is subnormal, and the scale keeps only the subnormal's few digits.

## Fix

- A pure rule in `src/engine/functions/normal-posterior-reach-math.ts`: the critical value times √(β/(α·κ)). Where
  α·κ and the ratio are both normal doubles it is the plain product, as before, bit for bit. Elsewhere each factor is
  split into a mantissa near 1 and a power of two (exact), the mantissas are combined, the exponent halved (made even
  first), and the result scaled once by that power of two through `timesPowerOfTwo`. A zero critical value answers 0.
- `normalPosterior` routes its reach through the rule; everything else is unchanged.

Carrying the exponent apart rather than the logarithm the issue suggests keeps every digit: a log and its exponential
would lose some at large magnitudes, which `scaledNumber.ts` already avoids for the same reason.

## Scope

- In: the interval's scale in `normalPosterior`, whichever of α, κ, β makes it degenerate.
- Out, with the reason:
  - The t critical value's cap below the largest double (#306). The issue's own formula has a critical value past the
    largest double, so after this fix it answers the cap times the exact scale: finite and wide, but still wrong
    until #306 replaces the cap. Its test pins that relation, so #306 must update it.
  - The posterior's own parameters: κ0·n·(x̄ − μ0)² in βn's shift, and κ0·μ0 in μn, can overflow where the answer does
    not (each answers `#NUM!` today). These are the update, not the interval.
  - BAYES.POISSON's scale 1/rate past the largest double, a genuine overflow of the mean, answered as Infinity.

## Verification

- Old against new over generated priors and data (tiny, huge and subnormal α, κ, β, levels across (0, 1)), compared
  with `Object.is` on all six outputs; every changed answer must be one where α·κ or the ratio was not a normal double.
- The changed answers checked against mpmath's √(β/(ακ)) times the same critical value.
- Pinned values from mpmath, added to `tests/tools/generate_bayes_reference.py` and checked by rerunning it.
- Tests: the issue's formula, a two-degree case with a finite critical value, a boundary just below and just past the
  largest double, a subnormal half-width, ordinary cases unchanged, error cases unchanged, and the rule itself in both
  directions. Each new test is broken once by reverting its part of the fix.
