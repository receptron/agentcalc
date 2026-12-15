# fix: the incomplete beta's side when x is near 1 (#193)

## Problem

`regularizedBetaFromLogs` chooses between the fraction for I_x(a, b) and 1 − I_(1−x)(b, a) by comparing x with the
turning point (a + 1) / (a + b + 2). Near 1 both x = exp(ln x) and that turning point keep their distance from 1 only
to an ulp of 1, and x rounds to exactly 1 when 1 − x is below half an ulp. Cases below the turning point then went to
the upper side, whose fraction ran far past its own turning point and could answer outside [0, 1]. For example,
`regularizedBetaFromLogs(Math.log1p(-40 / 1e20), Math.log(40 / 1e20), 1e20, 1)` was negative; the answer is e^(−40).
It happens with x below 1 too, where the turning point rounded: a = 288529998044112450, b = 32.93362099928781,
1 − x = 2.7144659012518293e-16. `=BINOM.DIST(0,1E308,4E-307,TRUE)` reaches it from a sheet; on #176's branch it is
`#NUM!`, on main it is outside [0, 1].

## Approach

- `src/engine/functions/beta-side-math.ts`, pure: `turningPoint` moved there unchanged, and `isBelowTurningPoint(x,
  complement, a, b)`. Up to ½ it is `x < turningPoint(a, b)`, as before. Above ½ it reads the side from the smaller
  quantities, which keep their own digits: `complement > turningPoint(b, a)`, with (b + 1) / (a + b + 2) = 1 − the
  turning point.
- `regularizedBetaFromLogs` takes its `belowTurn` from it. Nothing else changes, so an answer changes only where the
  decision flips.
- The branch starts from #176's head (2afa73ea), whose fraction work these cases go through, and is merged into main
  after #176.

## Verification

- The #176 generator, `tests/tools/generate_beta_huge_shape_reference.py`, gains mirrored cases: the huge shape first,
  1 − x = k / a, answered as 1 − I_(1−x)(b, a) by the same high-precision series. Spans stay past the power series'
  reach; within it, 1 − the series cancels for small answers, which is #187.
- `tests/engine/test_betaSideNearOne.ts`: the pure function both ways (x decides up to ½, 1 − x above, including
  pairs that disagree by their rounding; x at 1; a turning point rounded near 1; NaN), the issue's examples against
  closed forms, the rounded-turning-point case, BINOM.DIST examples, an upper-side case past the series' reach, a
  larger second shape within the front's own rounding, a seeded closed-form property I_x(a, 1) and I_x(a, 2) at huge
  a, and a seeded check that every answer lies in [0, 1].
- #176's `#NUM!` pins for `BINOM.DIST` past the turning point become answers: e^(−40) and a Poisson limit by mpmath.
- Differential against #176's head over generated inputs: every changed answer is a flipped decision, and each agrees
  with the limit Q(b, a (1 − x)) where that limit holds. A sweep with x just below 1 and a from where the turning point
  rounds finds no answer outside [0, 1].
- Mutants caught: the complement branch dropped or limited to x = 1, `>=`, the shapes swapped, the comparison
  reversed.

## Scope

- The power-series route near x = 1 (#187) is next and separate.
- The front exp(a ln x + b ln(1 − x) − ln B) keeps an absolute accuracy of a few ulps of b |ln(1 − x)|, on either side
  and with x below 1 too; filed as #200.
- With a tiny second shape the answers near x = 1 are less accurate than the closed-form cases, at moderate shapes as
  well; that is the tiny-shape accuracy of #152, not the side.
