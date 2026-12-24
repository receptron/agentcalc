# fix: BAYES.NORMAL's t critical value below the normal doubles, and at a subnormal ν (#423)

## Problem

1. A t critical value below the normal doubles, such as `=BAYES.NORMAL({"x"},0,1,0.5,1e300,5e-324)`'s, was rounded
   to a few units of the smallest double before the posterior's scale multiplied it, so the half-width kept only those
   units' digits.
2. At a subnormal ν such as 2·SMALLEST the tiny-ν closed form √ν·sinh(level/ν) overflows in sinh well before t does. Those levels fell
   to the mass search, whose target level/2 and measured mass are subnormal doubles, and its root was far off mpmath's.

## Approach

- Where level / (2 f(0)) is below the normal doubles, t is formed as a normal mantissa (the level scaled up by a power
  of two first) and a power of two. The half-width multiplies the mantissa by √(β/(α·κ)) and applies the power once at
  the end. t that small is in the mass's linear range at any ν.
- In `posteriorReach` only, at a subnormal ν, the half-width is exp(ln t + ln scale) with ln t = ln √ν + level/ν −
  ln 2 + ln(1 − e^(−2·level/ν)): one formula at every tiny level, on both sides of the cap, so no hand-off can make
  it fall. The shared critical values are unchanged: changing them moved their answers at the cap and near the
  largest double.
- At a normal ν the routes are main's; past the largest double the half-width is `#NUM!`.

## Tests

- `tests/tools/generate_bayes_level_target_reference.py` writes `bayes-normal-scaled-reach-reference.json`: mpmath's
  half-width at levels and ν whose t is below the normal doubles (scales plain and past the doubles' range), and at
  ν = 2·SMALLEST from a level of one minimum unit to beside the cap.
- `test_bayesSubnormalCritical.ts` checks both against mpmath, and that the half-width never falls from one level to
  the next across the cap or at a normal ν's hand-off from the log form to the search.
- `test_normalPosteriorFarReach.ts` checks its direct pins at a subnormal ν against mpmath, as the log form answers
  them rather than the search or the far route.
- Mutations each turn it red: no scaled t, no lift before the division, no log form in the posterior, no
  ln(1 − e^(−2·level/ν)) term, no subnormal-ν gate.
