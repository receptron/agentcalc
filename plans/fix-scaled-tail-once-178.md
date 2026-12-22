# fix: scale a subnormal tail before its last rounding, not after (#178)

## Problem

A caller that multiplies a probability from the incomplete beta by a power of 2 after it is returned rounds a
subnormal answer twice: once onto the subnormal grid, then again (halving) or at the coarser grid's step (doubling).

## Audit of `regularizedBetaFromLogs` callers

- Scaled afterwards, fixed here: the t mass ½·I_x(½, ν/2) (`studentCentralMass`, both routes); twice the t tail in
  `tTestProbability`, the coefficient tables (`testedRow`), Conover's post-hoc, Dunnett's single-comparison tail and
  Brunner–Munzel; twice the smaller F tail in `F.TEST` and Goldfeld–Quandt; twice the binomial tail in McNemar's exact p.
- Not scaled: the correlation p, the beta quadrature's tails, the binomial upper tail and the negative binomial CDF,
  `BETA`'s incomplete beta. Already scaled inside: the F tails' and the t tail's own `scale`.
- Left as they are: the noncentral t sums Poisson-weighted betas (many roundings by construction); the normal
  tails and `studentTwoTail` past `LARGE_DF` go through the incomplete gamma, whose `scale` handles only a factor above 1.

## Approach

- `scaled-once-math.ts` (pure): `scaledOnce(factor, compute)` returns factor · compute(1) as it stands wherever that
  and compute(1) are normal (the product is exact there, so the answer is main's bit for bit), and compute(factor)
  otherwise, the factor applied before the answer's own rounding.
- The t sites take `studentTwoTail`, P(|T| > t) whole, measured equal to twice the tail wherever that is normal.
- `fTwoSided` (distribution-families-math.ts) is twice the smaller F tail, shared by `F.TEST` and Goldfeld–Quandt.

## Tests

- `tests/tools/generate_scaled_tail_once_reference.py` (mpmath; the binomial exact): inputs where the old doubling or
  halving landed a unit away, the answers in units of the smallest double.
- `tests/engine/test_scaledTailOnce.ts`: each caller within half a unit of the reference; `scaledOnce` both ways.
