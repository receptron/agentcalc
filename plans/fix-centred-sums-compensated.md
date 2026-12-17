# Fix: centred sums of products lose small terms after a large running sum (#126)

## Problem

`correctedSumOfProducts` (`src/engine/functions/centredDeviations.ts`) added the products of deviations one after
another. A small product that follows a large running sum rounds away, so data whose large products cancel only
after the small ones answered 0: with x = [1, −1, ±2⁻²⁷ …, −1, 1] and y = [1, −1, ±2⁻²⁷ …, 1, −1] (mean 0 each),
COVARIANCE.S, SLOPE and CORREL were all exactly 0 where the true values are positive.

Reach: every caller of `correctedSumOfProducts` and `correctedSumOfSquares` — CORREL, PEARSON, RSQ, SLOPE,
INTERCEPT, STEYX, COVARIANCE.*, CORREL.TEST, PARTIAL.CORREL, CORREL.CI, the variances and standard deviations,
DEVSQ, the regression and risk-metric sums.

## Change

- New `compensatedDot.ts`: Ogita, Rump and Oishi's Dot2. Each product's error (Dekker's `twoProduct`) and each
  addition's error (`twoSum`) are carried beside the sum, so the result is as if worked in twice a double's
  precision, then rounded; each step's two errors are added together before joining the carry, as the paper's
  algorithm does. Where an entry is outside 2^±480 the sum is taken in order, as before: within it the split cannot
  overflow and every product of halves stays on the grid of the smallest doubles, so the products' errors are exact.
- `correctedSumOfProducts` uses it for the sum of products, and Neumaier's `compensatedSum` for the two sums in the
  correction term.
- The centring itself is unchanged (deviations from a mean rounded to a double), as the issue proposed.

## Decisions

- **Dot2, not the exact sum.** `exactDot`/`exactSum` (exact-residual-math.ts) were tried first. They give the same
  accuracy on the generated cases, but they allocate and were many times slower than the plain sum on large ranges.
  Dot2 uses constant auxiliary space and stays within a small factor of it. These sums carry every variance in the engine,
  so their speed matters.
- **What remains.** On generated data of the issue's shape, the error left comes from each deviation being rounded
  before the large products cancel, not from the summation; that is the centring, which this change leaves alone.

## Reference values

- `tests/tools/generate_effect_size_reference.py`: BOOTSTRAP.CI's BCa interval for `LAMBDA(x,STDEV.S(x))` was
  computed from numpy's `np.std`, whose rounded sums move a resample's or a jackknife sample's spread by an ulp,
  and BCa's points follow those ulps. With exact standard deviations, the interval is the one the engine now
  answers. The generator now uses an exact standard deviation, as it already did for the mean (`exact_mean`);
  two BCa cases changed.

## Tests

- `tests/engine/test_compensatedDot.ts`: Dot2's error bound against `exactDot` on generated cancelling and
  wide-range pairs; the small products kept where the sum in order loses them; the sum in order outside Dekker's
  range, including an entry near 2^1000; the issue's data through COVARIANCE.S, SLOPE and CORREL.
- `tests/engine/test_correctedSums.ts`: DEVSQ near 0 against its spread is now within an ulp of the deviations' sum
  of squares rounded once (it was pinned to the plain sum in order). Dot2 is not rounded once, so equality is not
  promised; a sample where it lands a neighbour away is pinned. The clamp at 0 is pinned with an input whose
  unclamped sum is negative.

## Limits

- Accuracy against exact arithmetic can move either way: the deviations are rounded before their products are
  summed, and an exact sum of rounded deviations may differ from the true one (x = [0, 1, 4], y = [−3, 4, −1]
  had COVARIANCE.S exactly 0 and now answers a value of the size of the deviations' rounding).
