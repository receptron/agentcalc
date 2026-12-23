# fix: BAYES.NORMAL's t critical value below the normal doubles, and at a subnormal ν (#423)

## Problem

1. A t critical value below the normal doubles, such as `=BAYES.NORMAL({"x"},0,1,0.5,1e300,5e-324)`'s, was rounded
   to a few units of the smallest double before the posterior's scale multiplied it, so the half-width kept only those
   units' digits.
2. At ν = 2·SMALLEST the tiny-ν closed form √ν·sinh(level/ν) overflows in sinh well before t does. Those levels fell
   to the mass search, whose target level/2 and measured mass are subnormal doubles, and its root was far off mpmath's.

## Approach

- Where level / (2 f(0)) is below the normal doubles, t is formed as a normal mantissa (the level scaled up by a power
  of two first) and a power of two. The half-width multiplies the mantissa by √(β/(α·κ)) and applies the power once at
  the end. t that small is in the mass's linear range at any ν.
- The tiny-ν closed form takes e^(level/ν)·√ν/2 as one exponential where sinh overflows. Past a rule's cap it
  answers as the search's contract says: the capped rule its cap, `studentCritical` NaN past the largest double.
- Past the cap the existing log route answers, as before; past the largest double the half-width is `#NUM!`.

## Tests

- `tests/tools/generate_bayes_level_target_reference.py` writes `bayes-normal-scaled-reach-reference.json`: mpmath's
  half-width at levels and ν whose t is below the normal doubles (scales plain and past the doubles' range), and at
  ν = 2·SMALLEST from where sinh overflows to beside the cap.
- `test_bayesSubnormalCritical.ts` checks both against mpmath, that the capped critical value stays at or below the
  cap, and that neither helper falls from one level to the next across it.
- Mutations each turn it red: no scaled t, no lift before the division, no single-exponential form, the search past the cap.
