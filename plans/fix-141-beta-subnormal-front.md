# fix: incomplete beta at the bottom of the doubles (#141)

## Problem

`regularizedBetaFromLogs` answers 0 where I_x(a, b) is a representable subnormal. The continued fraction's front
x^a (1−x)^b / B(a, b) was declared vanished once it fell below the smallest double, before the division by a, which
for a below 1 lifts the answer back up. `=CORREL.TEST({1;-1;0},{1;-1;1E-323})` answered 0 for an exact p that
rounds to the smallest double.

Measuring the fix against mpmath showed a second loss on the same path: a front formed as a subnormal is rounded to
the subnormals' coarse grid before the division, and a shape below 1 magnifies that rounding, so subnormal answers
were off by whole units of the smallest double.

Review found a third on the same guard: the fraction a·I/front itself can exceed 1 (most at a tiny second shape), so
a front lifted by it was still discarded.

## Fix

`src/engine/functions/beta-lower-front-math.ts`, used by the lower side of `regularizedBetaFromLogs`:

- `lowerAnswerLift(logComplement, a, b)`: an upper bound on ln(answer / front), −ln a for a below 1 plus
  −max(1, b)·ln(1 − x), the bound of the fraction from (1−t)^(b−1) ≤ max(1, (1−x)^(b−1)) on [0, x]. The vanishing
  test adds it on the lower side, so a front is 0 only when the answer itself is below half the smallest double.
  Where that bound is vast (shapes near the largest number) and the fraction then overflows to NaN, a front that
  vanished by the old test keeps its old answer, 0; otherwise the NaN is main's.
- `ROUND_UP_ROOM`: on the lower side the vanishing threshold is half the smallest double, below which e^y rounds to
  0 rather than up to the smallest. An exact tie at half is decided by the logarithms' own rounding and may come out
  either way. The upper side keeps the old threshold, so its answers are main's.
- `lowerTailFromFront(logFront, fraction, a, scale)`: where scale · front is below the normal doubles, the front is formed 2^k larger, with k
  bringing scale · front into the normal range with a bit to spare, and a is taken 2^k larger with it (an exact power of 2, in
  two steps since k may pass 1022). The division by a is then the one rounding of the answer, as it already was for a
  normal front, and the scale, ½ or 1, is applied exactly before it. Scaling the quotient back afterwards instead
  rounded twice wherever the answer is subnormal: once at the doubles' full precision, again on the subnormals' grid.
  Where a · 2^k overflows, the answer is far below the doubles unless the fraction is vast, and the quotient is
  scaled back as a fallback. A normal front that only the scale of ½ would take below the normal doubles is formed as is
  and multiplied by 2^k exactly, so the halving cannot drop its last bit. For a front below the normal doubles, k·ln 2
  is added to ln front in fdlibm's split form; below k's cap the sum lands just above
  ln of the smallest normal double, in a binade no finer than the front's, so the addition is exact. At the cap
  (a front below about e^−2125) it is not, which matters only where a vast fraction or a tiny a lifts such a front
  back into the doubles. The answer is capped at the scale, since a tiny a magnifies ln front's own rounding past 1.

`regularizedBetaFromLogs(logX, logComplement, a, b, scale = 1)` returns scale · I, for a scale of ½ or 1 (a power of
2, so it is exact, and not above 1, which the vanishing tests assume; the callers pass ½ and 1). On the continued
fraction's lower path the scale is applied before the single final rounding; the other routes (either tiny shape, near the mean, the series, the upper
side) multiply their rounded answer, which is the caller's old `scale * beta` bit for bit and can still round a
subnormal answer twice there. The t distribution passes ½ (`studentUpperTail`), and T.DIST.2T takes the beta
whole through `studentTwoTail` rather than doubling the half tail. Multiplying a subnormal tail by ½ afterwards rounded
it a second time: `=T.DIST.RT(9.8E80,4)` came out 0. Other callers that scale a beta tail afterwards are left to #178.

The continued fraction, its coefficients and the upper side are main's. Where the lower side's front is a normal
double, the arithmetic is main's, (front · fraction) / a, with the scale applied before the division (exactly, a front in the
lowest normal binade first taken 2^k larger with a) and the cap at 1;
at a scale of 1 that is main bit for bit apart from the cap. Answers move only where the lower side's front is below
the normal doubles, where a scaled answer is subnormal, near the vanishing threshold, or where main's answer was
above 1. On the main this branch started from, a subnormal front divided by a tiny first shape gave
`=BETA.DIST(0.25,5E-324,5E-324,TRUE)` 0 and `=BETA.DIST(0.25,1.5E-323,1.5E-323,TRUE)` ⅓; both are ½ now.

## Scope

- A second shape near the largest double stays `#NUM!` on both sides of the turning point, as on main: the fraction's
  coefficients overflow there. Retaking them with x applied first was tried during review and dropped. On the lower
  side it recovered answers, but the front a·ln x + b·ln(1 − x) − ln B(a, b) cancels when the first shape is large
  too, so `=BETA.DIST(9.69E-303,1E6,1E308,TRUE)` came out with a wrong seventh digit; on the upper side it turned
  `#NUM!` into values above 1. Filed as #176, which now covers both sides.
- The fraction's own error near x = 1 with a huge first shape (its first denominator cancels) is main's too and is
  filed as #179. Rounding once can carry that error across a subnormal boundary where main's coarse front hid it.
- Inverses at a subnormal target probability compare it with the rounded CDF, so a target within half a unit of it is
  decided by that rounding: `=BINOM.INV(64,0.9999912157575701,5E-324)` is now 0 where 1 is right (main's 1 came from
  its CDF of 0), and `=BETA.INV(5E-324,1,5E-324)` was wrong on main too. Filed as #183.
- The issue's first example, I at x = 1.25e-647 with a = b = ½, is below half the smallest double by mpmath, so 0 is
  its correctly rounded answer; the test pins that rather than the issue's estimate.

## Tests

`tests/engine/test_betaSubnormal.ts`:

- mpmath fixture (`tests/tools/generate_beta_subnormal_reference.py`, mpmath 1.3.0): answers on either side of each
  rounding boundary (0 or the smallest, 1 or 2 units, far above), for shapes below and above 1.
- The issue's examples, including CORREL.TEST on a sheet; 0 far below the doubles and 1 on the upper side.
- The helpers, both directions, with NaN, −∞ and a zero fraction; the answer bound; k past 1022.
- The scale: the t tails on a sheet, equal to scaling afterwards on every route wherever the lower front and the answer
  are normal (a subnormal front is shifted by a k that depends on the scale, so a normal answer may differ in its last bit).
- Review's example against I_x(1, b) = 1 − (1 − x)^b at a subnormal b.
- Generated shapes (seed printed, `BETA_SUBNORMAL_SEED`): agreement with the series' leading term to half a
  subnormal plus relative rounding, at first shapes below and above 1, also scaled by ½; I_x(1, b) at a subnormal b;
  the two-tailed t against twice the one tail; monotone in x.
