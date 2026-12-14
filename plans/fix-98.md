# fix: the ICC shift-invariance property compares the mean squares, not the ill-conditioned ratios (#98)

## Observed

`RELIABILITY_SEED=396401` fails "Cronbach's alpha and every ICC do not change when the whole table is shifted…" in `tests/engine/test_reliability.ts`. ICC2k before and after adding 7 to every rating differ by more than `SHIFT_TOLERANCE`.

## Cause: a test defect, not a code one

In the failing table, ICC(A,k)'s denominator MSB + (MSJ − MSE)/n is about a thousandth of its terms. A shift changes the mean squares only by rounding, but that cancellation amplifies the rounding past the property's fixed absolute tolerance. Both answers are as accurate as their inputs allow. `meanSquares` already works from deviations about the means.

Review turned up two more seeds of the same kind, and both also fail on main:

- `RELIABILITY_SEED=1885`: the denominator is exactly 0, so ICC2k is −Infinity before the shift and finite after it.
- `RELIABILITY_SEED=33023`: the denominator is exactly 0 in exact arithmetic, and rounding puts it either side.

Any tolerance on the ratios themselves has to guess each coefficient's conditioning.

## Fix

Every ICC is a function of the mean squares alone (`iccCoefficients`). So the property now checks the mean squares themselves:

- A whole-table shift must leave all four (MSB, MSJ, MSE, MSW) unchanged, to rounding relative to the largest of them.
- A per-rater shift must leave MSB and MSE unchanged, since those are the only two that ICC3 and ICC3k read.

The rounding allowance is relative to the larger of two things: the largest mean square, and the largest shifted rating squared. The rating term matters for a constant table, whose mean squares are all 0 but come out as rounding after a shift.

This checks shift invariance for every ICC without depending on any coefficient's conditioning. A table where a coefficient is undefined no longer fails falsely.

Cronbach's alpha divides by the variance of the row totals (k·MSB), so it has the same weakness. `RELIABILITY_SEED=2573` draws rows whose totals are equal in exact arithmetic, and alpha comes out as rounding. The fix:

- Alpha is compared only where MSB is more than `TOTAL_VARIES_FROM` of the rounding scale (the larger of the largest mean square and the largest rating squared), so rounding noise in a constant table does not count as variance.
- The tolerance is relative to |1 − alpha|, because the rounding moves alpha in proportion to that.
- The mean-square checks run before alpha. An alpha error (`RELIABILITY_SEED=3225`, where the totals never vary) no longer skips them.

The seed already prints, both in a console line and in the suite's title, so a failing case can be rerun.
