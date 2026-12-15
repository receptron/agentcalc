# fix: the incomplete beta's side when x rounds to 1 (#193)

## Problem

`regularizedBetaFromLogs` chooses between the fraction for I_x(a, b) and 1 − I_(1−x)(b, a) by comparing x with the
turning point (a + 1) / (a + b + 2). It takes x as exp(ln x). When 1 − x is below half an ulp of 1, x is exactly 1, so
every such case goes to the upper side, even one below the turning point. The upper side then evaluates the fraction
for I_(1−x)(b, a) far past its own turning point and can answer outside [0, 1]. For example,
`regularizedBetaFromLogs(Math.log1p(-40 / 1e20), Math.log(40 / 1e20), 1e20, 1)` was negative; the answer is e^(−40).
`=BINOM.DIST(0,1E308,4E-307,TRUE)` reaches it from a sheet; on #176's branch it is `#NUM!`, on main it is outside [0, 1].

## Approach

- `src/engine/functions/beta-side-math.ts`, pure: `turningPoint` moved there unchanged, and `isBelowTurningPoint(x,
  complement, a, b)`. Wherever x is below 1 it is `x < turningPoint(a, b)`, as before. With x rounded to 1 it reads the
  side from the complement, which still carries the distance from 1: `complement > turningPoint(b, a)`.
- `regularizedBetaFromLogs` takes its `belowTurn` from it. Nothing else changes, so answers with x below 1 keep their
  bits.
- The branch starts from #176's head (2afa73ea), whose fraction work these cases go through, and is merged into main
  after #176.

## Verification

- The #176 generator, `tests/tools/generate_beta_huge_shape_reference.py`, gains mirrored cases: the huge shape first,
  1 − x = k / a, answered as 1 − I_(1−x)(b, a) by the same high-precision series. Spans stay past the power series'
  reach; within it, 1 − the series cancels for small answers, which is #187.
- `tests/engine/test_betaSideNearOne.ts`: the pure function both ways (x below 1 decides as before, including where x
  and 1 − x disagree by their rounding; x at 1 reads the complement; NaN), the issue's examples against closed forms,
  BINOM.DIST examples, a seeded closed-form property I_x(a, 1) and I_x(a, 2) at huge a, and a seeded check that every
  answer lies in [0, 1].
- #176's `#NUM!` pins for `BINOM.DIST` past the turning point become answers: e^(−40) and a Poisson limit by mpmath.
- Differential against #176's head over generated inputs: answers change only where x is 1, and each changed answer
  agrees with the limit Q(b, a (1 − x)).
- Mutants caught: the complement branch dropped, `>=`, the shapes swapped, the comparison reversed, and the complement
  used for every x above ½.

## Scope

- The power-series route near x = 1 (#187) is next and separate.
- With a tiny second shape the answers where x is 1 are less accurate than the closed-form cases, but so are the same
  cases at moderate shapes where x is below 1; that is the tiny-shape accuracy of #152, not the side.
