# fix: DIST's ppf can answer outside its family's support (#136)

## Problem

`truncatedQuantile` inverts Φ through `normalQuantileOfLog`, and the round trip is accurate only to the last place,
so near q = 0 or 1 it can land just past a or b. Nothing clamps it. A large scale turns that last place into a large
miss: `=DIST("truncnorm",1E-20,{0.05859375,10,-5.859375E18,1E20},"ppf")` answered −3072 where the support starts at 0.

## Scope

- The support is read in one place for every family: `quantile` in `distribution-fit-families.ts`, which already
  answers the support's ends at q = 0 and 1. The clamp goes there, so it covers every family's ppf, not only truncnorm's.
- The rule is a pure function in its own file, `support-clamp.ts`: `intoSupport(y, lower, upper)`.
- Left out: making each family's ppf itself more accurate near its ends. The clamp never moves an answer further from
  the exact quantile, which lies inside the support.

## Verification

- Old and new code ran side by side over generated parameters for every family: ordinary and very large loc and
  scale, with q near 0, near 1 and anywhere. They differ only where the old answer was outside the support. Every such
  case in the sample was truncnorm.
- `tests/engine/test_quantileInSupport.ts`, with a printed seed (`QUANTILE_SUPPORT_SEED`):
  - `intoSupport` keeps inside values, moves outside ones to the nearer end, and leaves NaN.
  - Every family's ppf answers inside its support over the same generator.
  - The issue's formula answers 0, and a truncnorm at the last q below 1 answers its upper end exactly.
- The old code fails the property and the formula.
