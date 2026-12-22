# fix: scale a subnormal tail before its last rounding, not after (#178)

## Problem

A caller that multiplies a probability from the incomplete beta by a power of 2 after it is returned rounds a
subnormal answer twice: once onto the subnormal grid, then again (halving) or at the coarser grid's step (doubling).

## Audit of `regularizedBetaFromLogs` callers

- Scaled afterwards, fixed here: the t mass ½·I_x(½, ν/2) (`studentCentralMass`, both routes); twice the t tail in
  `tTestProbability`, the coefficient tables (`testedRow`), LINEST's `inference` (`ols-math.ts`), Conover's post-hoc,
  Dunnett's single-comparison tail and Brunner–Munzel; twice the smaller F tail in `F.TEST` and Goldfeld–Quandt; twice the binomial tail in McNemar's exact p.
- Not scaled: the correlation p, the beta quadrature's tails, the binomial upper tail and the negative binomial CDF,
  `BETA`'s incomplete beta. Already scaled inside: the F tails' and the t tail's own `scale`.
- Left as they are: the noncentral t sums Poisson-weighted betas (many roundings by construction); `ANSARI.TEST`'s
  exact p is a count ratio, not a beta; twice a normal tail (two-sided z, and `studentTwoTail`'s own branch past `LARGE_DF`) is a separate change: the whole two-sided normal tail is the incomplete gamma at z²/2 without a
  scale, while a halved one-sided normal tail would need the gamma's `scale` below 1.

## Approach

- `scaled-once-math.ts` (pure): `scaledOnce(factor, compute)` returns factor · compute(1) as it stands wherever that
  product is normal, so every normal answer is main's bit for bit, and compute(factor) otherwise, the factor applied
  before the answer's own rounding.
- The t sites take `doubledStudentTail(t, ν)` = `scaledOnce(2, scale => studentUpperTail(t, ν, scale))`; past
  `LARGE_DF` that passes the scale to the incomplete gamma, which takes a factor above 1.
- `largeShapeBeta.ts`'s expansion about the mean multiplied a subnormal exponential by its factors, rounding on the
  subnormal grid at each product; a subnormal exponential is now taken raised by a power of 2 and lowered once at the
  end. A normal exponential keeps main's products exactly (a product that falls below the normals after it still
  rounds there); a scale too large to raise further keeps main's path.
- `normalUpperTail` with a scale of 2 or more passes the ½ into the gamma's own scale only where main's halved tail is
  below the smallest normal (0 included), so twice a normal tail (the t's past `LARGE_DF`) is not halved after
  rounding; a normal answer keeps main's halving, which the gamma at another scale can move by a unit.
- A p that is normal is main's; a quantity computed downstream from a subnormal p (an adjusted p in `CONOVER.TEST`,
  Dunnett's Bonferroni bound) starts from the once-rounded p and can move in its last unit, normal or not.
- The incomplete beta's lower side took a front as vanished by the unscaled bound; a scale above 1 now lifts that
  bound by ln scale (`lowerScaleLift`), so a doubled tail of a unit or so, and an inverse's scaled target, is no
  longer 0.
- `fTwoSided` (distribution-families-math.ts) is twice the smaller F tail, shared by `F.TEST` and Goldfeld–Quandt.

## Tests

- `tests/tools/generate_scaled_tail_once_reference.py` (mpmath; the binomial exact): inputs where the old doubling or
  halving landed a unit away, and large-shape rows that check against a naive scaled retry of the expansion (main
  agrees there), the answers in units of the smallest double.
- `tests/engine/test_scaledTailOnce.ts`: each caller within half a unit of the reference; through the formulas
  (`BRUNNERMUNZEL.TEST`, `CONOVER.TEST`, `F.TEST`, `GOLDFELDQUANDT.TEST`) an odd count of the smallest double, which
  doubling a rounded tail never gives; a doubled t tail in the first normal binade as the plain product; `scaledOnce`
  both ways.
