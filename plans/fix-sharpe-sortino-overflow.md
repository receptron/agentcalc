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

- Rule: one pure predicate, `mayRescue` (new, `ratio-rescue-math.ts`), decides the path for both ratios. It is true
  only for finite excess returns, a finite level and finite periods above 0. Every other input takes a path that
  preserves main's SHARPE or SORTINO results and error precedence, with main's checks in main's order (historical: as
  of this fix; #333 later reworked SORTINO's rescue path as one exact rational, while rejected inputs still keep
  main's plain squares, see `plans/fix-sortino-downside-sum.md`). The rule deliberately rejects some inputs the rescue would
  answer safely (a tiny shortfall with periods NaN or +Infinity): they keep main's answer, which may be less good.
- In range: on the rescue path, `annualisedRatio` still divides main's plain way wherever main's plain mean is finite
  and the spread sits at exponent 0. Only finite inputs whose plain mean or spread left the range take the scaled path.
- SHARPE's spread: `scaledSampleStdev` (#324), a `ScaledNumber`. Exponent 0 is the plain `sampleStdev`.
- SORTINO's downside deviation (historical: removed by #333): `scaledDownsideDeviation` (new, `downside-deviation-math.ts`). It is main's plain root
  at exponent 0 unless the squares of finite excess returns made it 0 or infinite; then it is the root of the shortfalls shifted
  down by their largest power of two (`scaleExponent` over the shortfalls, not the whole excess, so tiny shortfalls
  beside large gains are shifted up), its squares summed with Neumaier's compensation (`compensatedSum`), since
  shifted the largest square is near 1 and a plain sum drops every square below half its last unit.
- Scaled path: `annualisedScaledRatio` (new, `scaled-ratio-math.ts`) forms `(Σ over / n) / spread · √periods` with
  every power of two carried apart until the end. The numerator is the exact sum (`dyadicScaledSum`), not a rounded
  mean, so a sum that rounds to 0 or drops its small terms keeps its sign and digits; √periods is applied before the
  power is restored, so a tiny ratio times a huge √periods, or a ratio just past the largest double brought back by a
  small one, is kept. It goes through `scaledProduct` and `scaledRatio`.

## Scope

Fixed: `SHARPE` and `SORTINO` for any series of finite excess returns whose plain mean or spread left the double
range. Every answer whose plain mean and spread were in range, or that `mayRescue` rejects (a non-finite return,
level or periods, or periods at or below 0), was unchanged bit for bit by this fix. Since #333 SORTINO's rescue path is one exact rational and its in-range
answers change; rejected inputs still keep main's arithmetic (`plans/fix-sortino-downside-sum.md`).

Left:

- SHARPE inherits `sampleStdev`'s spread, as `STDEV.S` does: a spread of distinct tiny values that underflows to 0 is
  `#DIV/0!` (`=SHARPE({1E-200,2E-200},0,1)`), and neighbours near the largest double lose their gap where
  `sampleStdev`'s overflow rescue rounds them (`=SHARPE({1E308,1.0000000000000002E308},0,1)`) (#329).
- An excess `r - level` that itself overflows (`r` near the largest double and `level` of the other sign): the
  inputs to every rule are then infinite, as on main.
- Shortfalls whose squares fall among the subnormals without all reaching 0 keep main's plain root and its lost
  digits; only a root of exactly 0 is rescued.
- `VOLATILITY` is out of scope.

## Limits

- The scaled path rounds: the exact sum to 53 bits; SHARPE's shifted spread as `sampleStdev` rounds it, or SORTINO's
  shifted squares, their compensated sum, its division by n and its root; √periods; the sum times √periods; n times
  the spread's mantissa; the quotient; and, for a subnormal answer, once more as its power is restored. Shifting a
  value far below the largest can also round it among the subnormals, below any digit of the result.
- Near the largest double the finite-or-`#NUM!` decision follows those roundings, as #319's does for `VAR.PARAM`:
  `=SORTINO({8.778810012547002E127,-2.819417967180913E-181,0},0,1)` is `#NUM!`, though its exact ratio lies a fraction
  of a unit below the largest double; the test pins it as an engine snapshot.

## Verification

- Differential: main's `risk-metrics-math.ts` (`origin/main`) copied verbatim into a scratch harness, run beside the
  new code over generated series (near-largest values of both signs, wide magnitudes, subnormals, signed zeros, NaN
  and infinities, powers of two far apart, equal values, empty and short series), levels, and periods (tiny, huge,
  fractional, at or below 0, infinite), comparing numbers with `Object.is` and errors as strings. Every
  rescue-triggering series is also crossed with every rejected period and level. No answer that `mayRescue` rejects,
  or whose plain mean and spread were in range, may change; every answer finite on main that
  changed must have been ±0 from a division by infinity; a sample of changed answers is held to an exact-Fraction
  mpmath oracle.
- References from mpmath in `tests/tools/generate_sharpe_sortino_overflow_reference.py`, pinned in
  `tests/engine/test_sharpeSortinoOverflow.ts` with the abnormal inputs (empty, one value, no spread, no shortfall,
  NaN and infinities, periods at or below 0, rejected periods beside a tiny shortfall) and the unit tests of
  `scaledDownsideDeviation` and `mayRescue` (each operand non-finite on its own, periods 0 and negative, all finite).
- Each listed reversion fails at least one test: the plain mean kept where it overflows, a shifted spread sent down
  the plain path, the spread unshifted, the exact sum replaced by a plain one, the count or √periods dropped from the
  scaled path, √periods applied after the power is restored, the rescued squares summed plainly, the rescue dropped,
  the shift taken over the whole excess or applied the wrong way, each clause of `mayRescue` dropped in turn, and the
  in-range plain path dropped (pinned by main compatibility snapshots).
