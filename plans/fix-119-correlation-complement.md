# fix #119: CORREL.TEST is 0 when r rounds to ±1

## Problem

`correlationTail(r, n)` forms ln(1 − r²) as log1p(r) + log1p(−r). Once r rounds to ±1 that is −∞ and p is 0,
though the data's own 1 − r² is far from 0: `=CORREL.TEST({1;-1;0;0},{1;-1;1.4E-8;-1.4E-8})` answers 0.
CORREL.CI has the same loss through atanh(r): `=CORREL.CI` of x and 10⁹·x at a tiny "less" confidence centres
on an r an ulp short of 1 and puts the upper bound far below it. PARTIAL.CORREL's pval and interval go through
the same two functions.

## Rule

`src/engine/functions/correlation-complement-math.ts`, pure:

- `correlationComplement(pairs)`: 1 − r² as ‖e‖²/‖ỹ‖², e the residual of centred y on centred x after two
  projection passes; computed both ways round and the smaller kept (rounding only adds to a residual, and
  data in an exact ratio leaves none in the direction whose slope is exact). Scaled by `pairScaled` so data
  near the ends of the number range stays in range. `#DIV/0!` as CORREL.
- `sharperComplement(pairs, r)`: that value only for |r| > ½. Nearer 0, 1 − r² rounds toward 1 and loses the
  digits of r² that the existing logs keep, so small correlations keep their existing route unchanged.

Callers pass it on as an optional argument:

- `correlationTail(r, n, complement?)` takes ln(1 − r²) = ln q and ln r² = log1p(−q) from it when given.
- `fisherInterval(..., complement?)` places r = sign·√(1 − q) and z = sign·(ln(1 + |r|) − ½ ln q).
- CORREL.TEST's Pearson p, CORREL.CI, and PARTIAL.CORREL's interval and p (on the residuals) use it.
- CORREL's and PARTIAL.CORREL's displayed r are unchanged.

## Accuracy

Each residual entry carries rounding of about ε of the spread, so √(1 − r²) is good to a few ε·√n absolutely.
Far below that, p is right in sign only. Where √(1 − r²) is not above ε·√n (and not exactly 0) the residual is all
rounding, and the r route is kept: equal residuals in PARTIAL.CORREL still give r = 1 and p = 0. The test states
this model and checks against it.

## Verification

- `tests/tools/generate_correlation_complement_reference.py` (mpmath 1.3.0, exact fractions on the doubles
  read) writes `tests/engine/fixtures/correlation-complement-reference.json`: CORREL.TEST, PARTIAL.CORREL and
  CORREL.CI cases within rounding of ±1, the issue's two examples, and data in an exact ratio.
- `tests/engine/test_correlationComplement.ts`: the fixture under the accuracy model, the issue's examples,
  the pure rule's error cases, symmetry, scaling and threshold, and generated pairs (seed printed,
  `CORRELATION_COMPLEMENT_SEED` to rerun): p unchanged for |r| ≤ ½, agreement with the r route wherever r
  still resolves 1 − r².

## Scope

Spearman's CORREL.TEST p keeps the r route: its rho is a ratio of rank sums with a small denominator, so
1 − rho² is either exactly 0 or far above rounding. Kendall's p does not use 1 − r².
