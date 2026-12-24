# fix: answer the cap for every capped Student's t root past it (#469)

## Problem

`cappedStudentUpperQuantile` and `cappedStudentCritical` stop their doubling below the largest double. Where the root
is past that cap, the search answered its last point below it, and how near that point came depended on the input: at
ν = 0.1, q = 6.685954314150127e-32 answered 8.988465674311572e307 and the next double up a larger value, where both
roots are past the cap. #549 settled the other route switches the issue lists (the subnormal target's scale, the
closed-form critical value); this was the one left.

## Change

- `isRootPastCap(equation, df, cap)` decides whether the root is past a cap below the largest double the way
  `isCappedStudentCriticalPastCap` already did: from the pair residual where the root is polished, else from the
  rounded measure, as the search's bisection reads it. `isCappedStudentCriticalPastCap` now calls it.
- `studentUpperQuantileHalf` answers the cap at once when its bracket stopped there and the root is past it, so every
  such root gets one answer.

## Scope

The capped searches only; the uncapped ones answer NaN past the largest double as before. Adjacent inputs are guaranteed in order
inside the polished range of ν (fractional ν from 2^-26 up to 1) and where a capped root crosses its cap. Outside the
polished range nothing is polished, so at any change of route (a subnormal target's scale, tail or central mass, a
closed form or the search) adjacent inputs may be out of order; `docs/functions.md` says so by category, with examples
at ν = 2.5, 9.5, 11, 270, 2^-27 and 2^-61. Review found a new switch each time a list of them was written, so the docs
state the guarantee and except everything else.

## Verification

- `tests/engine/test_studentQuantileSmallDf.ts`: the issue's pair both answer the cap; at ν across the polished range a
  bisected tail where the capped root crosses the cap answers the cap, the next double up answers below it, and the
  answers over the doubles around it are ordered; a near-cap critical value is still below the cap; a capped search
  whose root is past the cap answers `BRACKET_CAP` (the test pinned main's last point below it).
- The suites of every caller of the capped searches (power, Bayesian posterior and noncentral t) pass unchanged.
