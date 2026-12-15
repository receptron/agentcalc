# fix: incomplete beta at the bottom of the doubles (#141)

## Problem

`regularizedBetaFromLogs` answers 0 where I_x(a, b) is a representable subnormal. The continued fraction's front
x^a (1−x)^b / B(a, b) was declared vanished once it fell below the smallest double, before the division by a, which
for a below 1 lifts the answer back up. `=CORREL.TEST({1;-1;0},{1;-1;1E-323})` answered 0 for an exact p that
rounds to the smallest double.

Measuring the fix against mpmath showed a second loss on the same path: a front formed as a subnormal is rounded to
the subnormals' coarse grid before the division, and a shape below 1 magnifies that rounding, so subnormal answers
were off by whole units of the smallest double.

Review then found two more on the same guard. The fraction a·I/front itself can exceed 1 (most at a tiny second
shape), so a front lifted by it was still discarded. And with b near the largest number the fraction's coefficients
overflow before x scales them back (∞ · x, or ∞ · 0 when x underflowed): `=BETA.DIST(1E-310,1,1E308,TRUE)` was
`#NUM!` on main, and the lower threshold would have widened that band.

## Fix

`src/engine/functions/beta-lower-front-math.ts`, used by the lower side of `regularizedBetaFromLogs`:

- `lowerAnswerLift(logComplement, a, b)`: an upper bound on ln(answer / front), −ln a for a below 1 plus
  −max(1, b)·ln(1 − x), the bound of the fraction from (1−t)^(b−1) ≤ max(1, (1−x)^(b−1)) on [0, x]. The vanishing
  test adds it on the lower side, so a front is 0 only when the answer itself is below half the smallest double.
  Where that bound is vast (both shapes near the largest number) and the fraction then overflows to NaN, a front
  that vanished by the old test keeps its old answer, 0.
- `ROUND_UP_ROOM`: on the lower side the vanishing threshold is half the smallest double, below which e^y rounds to
  0 rather than up to the smallest. An exact tie at half is decided by the logarithms' own rounding and may come out
  either way. The upper side keeps the old threshold, so its answers are main's.
- `lowerTailFromFront(logFront, fraction, a, scale)`: where the front or the answer (scale · front · fraction / a) is
  below the normal doubles, the front is formed 2^k larger, with k bringing both into the normal range, then divided,
  scaled, and scaled back by an exact power of 2, so the answer is rounded once. k·ln 2 is added in fdlibm's split
  form, which is exact for a front's logarithm below 2^11 in size; past that the answer is far below the doubles
  unless the first shape is tiny. The answer is capped at the scale on both paths, since a tiny a magnifies ln
  front's own rounding past 1.

`regularizedBetaFromLogs(logX, logComplement, a, b, scale = 1)` returns scale · I, for a scale up to 1 (the
vanishing tests do not allow for a larger one, and no caller passes one). On the continued fraction's lower path the
scale is applied before the single final rounding; the other routes (tiny shape, near the mean, the series, the upper
side) multiply their rounded answer, which is the caller's old `scale * beta` bit for bit and can still round a
subnormal answer twice there. The t distribution passes ½ (`studentUpperTail`), and T.DIST.2T takes the beta
whole through `studentTwoTail` rather than doubling the half tail. Multiplying a subnormal tail by ½ afterwards rounded
it a second time: `=T.DIST.RT(9.8E80,4)`, 0.66 smallest doubles, came out 0. Other callers that scale a beta tail
afterwards are left to #178.

`src/engine/functions/beta-fraction-terms-math.ts`: the fraction's even and odd coefficients. On the lower side
only, a coefficient that comes out past the doubles is taken again with x applied before the large shape. The upper
side keeps the direct coefficients: there x is near 1, the retry does not make the fraction converge, and it turned
main's NaN into wrong finite answers (`=BINOM.DIST(0,1E308,4E-307,TRUE)` came out above 1).

Where the lower side's front and answer are both normal doubles, the arithmetic is as before, bit for bit, apart from
the cap at 1, and every coefficient that was finite is unchanged; the upper side is main's. Answers move only where
the lower side's front or answer is below the normal doubles, near the vanishing threshold, where main's answer was
NaN, or where it was above 1. A subnormal front divided by a tiny first shape can give a normal answer, which moves
too: `=BETA.DIST(0.25,5E-324,5E-324,TRUE)` was 0 and `=BETA.DIST(0.25,1.5E-323,1.5E-323,TRUE)` was ⅓ on main, both now
½ as they should be.

## Scope

- The fraction's own error near x = 1 with a huge first shape (its first denominator cancels) is main's too and is
  filed as #179. Rounding once can carry that error across a subnormal boundary where main's coarse front hid it.

- Only the lower side changes. The upper side keeps main's threshold and arithmetic. Its own overflow for a shape near
  the largest number past the turning point (`#NUM!` on main too) needs a different evaluation there, filed as #176.
- The issue's first example, I at x = 1.25e-647 with a = b = ½, is below half the smallest double by mpmath, so 0 is
  its correctly rounded answer; the test pins that rather than the issue's estimate.
- For a front so far below the doubles that k reaches its cap (the reciprocal of 2^k must stay normal), the answer
  may still be rounded twice; only a tiny first shape lifts such a front back into the subnormals.

## Tests

`tests/engine/test_betaSubnormal.ts`:

- mpmath fixture (`tests/tools/generate_beta_subnormal_reference.py`, mpmath 1.3.0): answers on either side of each
  rounding boundary (0 or the smallest, 1 or 2 units, far above), for shapes below and above 1.
- The issue's examples, including CORREL.TEST on a sheet; 0 far below the doubles and 1 on the upper side.
- The helpers, both directions, with NaN, −∞, a zero fraction, x = 0 and an overflowing shape; the answer bound.
- Review's examples against I_x(1, b) = 1 − (1 − x)^b, including BETA.DIST at b = 1E308 on a sheet.
- Generated shapes (seed printed, `BETA_SUBNORMAL_SEED`): agreement with the series' leading term to half a
  subnormal plus relative rounding; I_x(1, b) at a subnormal b and at b near the largest number; monotone in x.

The formerly-NaN answers at b near the largest number were checked against the series summed in mpmath at a
precision high enough for ln Γ(b) − ln Γ(a + b) (mpmath's own betainc, and the same series at the fixture's
precision, lose every digit there).
