# fix: SHARPE and SORTINO answer #NUM! where the excess returns' plain sum overflows (#327)

## Problem

Both ratios took `sampleMean(over)`, a plain sum, over the excess returns `over = r - level`, so a series whose sum
passes the largest double had an infinite mean and answered `#NUM!` though the ratio is scale-free and finite:
`=SHARPE({1E308,1.7E308},0,1)` was `#NUM!` where `=SHARPE({1,1.7},0,1)` is 2.7274118702909695.

The same family, found while widening the view:

- SHARPE's spread is `sampleStdev`, whose value can itself be past the largest double (`{1.79E308,-1E308}`); the
  ratio was then the mean over infinity, 0, though it is finite and nonzero.
- SORTINO squares the shortfalls. A square that overflows made the downside deviation infinite and the ratio 0
  (`=SORTINO({1,-1E200,2},0,1)`); squares that all underflow made it 0 and the answer `#DIV/0!`
  (`=SORTINO({1,-1E-200,2},0,1)`), though both ratios are finite.

## Fix

- Mean: `overflowFreeMean` (#324). It is `sampleMean` wherever that is finite or a return is not, so every finite
  mean is unchanged.
- SHARPE's spread: `scaledSampleStdev` (#324), a `ScaledNumber`. Exponent 0 is the plain `sampleStdev`.
- SORTINO's downside deviation: `scaledDownsideDeviation` (new, `downside-deviation-math.ts`). It is main's plain root
  at exponent 0 unless that root is 0 or infinite; then it is the root of the shortfalls shifted down by their largest
  power of two (`scaleExponent` over the shortfalls, not the whole excess, so tiny shortfalls beside large gains are
  shifted up). Shifting by a power of two is exact, so the root shifts by the same power and nothing else.
- Ratio: `meanOverSpread` divides plainly at exponent 0, the main path bit for bit; a shifted spread goes through
  `scaledRatio` (`scaledSum.ts`), which brings both near 1 and restores the power once, so the common power cancels.

## Scope

Fixed: `SHARPE` and `SORTINO` for any series of finite excess returns. Changed answers are only those whose plain
mean, spread or downside deviation left the double range on main; every answer whose intermediates were in range is
unchanged bit for bit.

Left:

- An excess `r - level` that itself overflows (`r` near the largest double and `level` of the other sign): the
  inputs to every rule are then infinite, as on main.
- Shortfalls whose squares fall among the subnormals without all reaching 0 keep main's plain root and its lost
  digits; only a root of exactly 0 is rescued.
- `VOLATILITY` takes the same `sampleStdev` and answers `#NUM!` where the spread is past the largest double, which is
  right, as its answer is the spread.

## Limits

- An overflowing mean is the exact sum rounded once, then divided, as in #324.
- The rescued root and ratio each round once; a ratio among the subnormals rounds twice, the mantissas' quotient
  before its power is restored.

## Verification

- Differential: main's `risk-metrics-math.ts` copied verbatim into a scratch harness, run beside the new code over
  generated series (near-largest values of both signs, wide magnitudes, subnormals, signed zeros, NaN and infinities,
  equal values, empty and short series), levels and periods, comparing numbers with `Object.is` and errors as strings.
  Every answer finite on main must be unchanged or have had an out-of-range intermediate over finite excess returns;
  a sample of changed answers is held to an exact-Fraction mpmath oracle.
- References from mpmath in `tests/tools/generate_sharpe_sortino_overflow_reference.py`, pinned in
  `tests/engine/test_sharpeSortinoOverflow.ts` with the abnormal inputs (empty, one value, no spread, no shortfall,
  NaN and infinities, periods at or below 0) and the unit tests of `scaledDownsideDeviation`.
- Each listed reversion fails at least one test: either plain mean restored, the spread unshifted, the ratio ignoring
  the power, the rescue dropped, its overflow or underflow branch dropped, the shift taken over the whole excess or
  applied the wrong way, and a non-finite return kept on the plain path.
