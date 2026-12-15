# fix #119: CORREL.TEST is 0 when r rounds to ±1

## Problem

`correlationTail(r, n)` forms ln(1 − r²) as log1p(r) + log1p(−r). Once r rounds to ±1 that is −∞ and p is 0,
though the data's own 1 − r² is far from 0: `=CORREL.TEST({1;-1;0;0},{1;-1;1.4E-8;-1.4E-8})` answers 0.
CORREL.CI has the same loss through atanh(r): CORREL.CI of x and 10⁹·x at a tiny "less" confidence centres on an
r an ulp short of 1 and puts the upper bound far below it.

## Rule

`src/engine/functions/correlation-complement-math.ts`, pure:

- `correlationComplement(pairs)`: 1 − r² worked exactly and rounded once. Every double is an integer times a
  power of two (`dyadicOf`), so with c(a, b) = n·Σab − Σa·Σb in BigInt,
  1 − r² = (c(x, x)·c(y, y) − c(x, y)²) / (c(x, x)·c(y, y)) exactly; the ratio is rounded once with a sticky bit.
  `#DIV/0!` for fewer than two pairs, a side that never varies, or a value that is not finite. Beside it:
  its logarithm, from a 64-bit BigInt quotient where the rounded value is subnormal or 0 (three pairs can have a
  representable p with 1 − r² below the doubles), and |r| = √(c(x, y)²/(c(x, x)·c(y, y))) rounded once by an
  integer square root with a sticky bit.
- `sharperComplement(pairs, r)`: that value only for |r| > ½. Nearer 0, 1 − r² rounds toward 1 and loses the
  digits of r² that the existing logs keep, so small correlations keep their existing route unchanged.

A residual in doubles was tried first and dropped: its own rounding (ε of the spread in each entry) is the size
of the quantity near ±1, so exact ratios left noise and genuine small complements could not be told from it.

Callers pass the value on as an optional argument:

- `correlationTail(r, n, complement?)` takes ln(1 − r²) from its logarithm and ln r² = log1p(−q) when given.
- `fisherInterval(..., complement?)` places r = sign·|r| and z = sign·(ln(1 + |r|) − ½ ln q), so a bound with no
  reach is the exact r rounded once.
- CORREL.TEST's Pearson p and CORREL.CI use it. CORREL's displayed r is unchanged.
- `dyadic-sum-math.ts` exports its existing `dyadicOf`, `roundedToDouble` and `bitLength` for this.

## Verification

- `tests/tools/generate_correlation_complement_reference.py` (mpmath 1.3.0, Python fractions on the doubles
  read) writes `tests/engine/fixtures/correlation-complement-reference.json`: CORREL.TEST and CORREL.CI cases
  within rounding of ±1, one-sided bounds placed mid-range where they move with every digit of 1 − r², the
  issue's two examples, and data in exact ratios.
- `tests/engine/test_correlationComplement.ts`: 1 − r² equal to the exact one rounded, p and bounds against the
  fixture, the issue's examples, error cases, the ends of the number range, many pairs, the threshold, and
  generated pairs (seed printed, `CORRELATION_COMPLEMENT_SEED` to rerun): p unchanged for |r| ≤ ½, agreement
  with the r route wherever r still resolves 1 − r².

## Scope

- PARTIAL.CORREL is left as it was. Its r is the correlation of residuals already rounded by the covariate fit,
  so the exact 1 − r² of those residuals is that rounding's, not the data's: where y is x plus a covariate the
  residuals differ by rounding and r = 1, p = 0 is the right answer.
- Spearman's CORREL.TEST p keeps the r route. Its 1 − rho² can fall below rounding only far out in n (rho is a
  ratio of rank sums, 1 − rho at least of order 1/n³), where p is a power (n − 2)/2 of it and underflows either
  way. Kendall's p does not use 1 − r².
- A p just above the smallest subnormal can come out 0: `regularizedBetaFromLogs` drops a front factor below the
  doubles before dividing by a shape under 1. That is in the shared beta function, not this rule.
