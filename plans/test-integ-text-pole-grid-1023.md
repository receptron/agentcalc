# test: the generated INTEG.TEXT 'any body' check skips a pole its grid steps over (#1023)

## Symptom

`INTEG_SEED=876244` fails "any body": for `(TAN((x * -1)))^3` on [2.38, 0.64], F(b) − F(a) of INTEG.TEXT's
`-(1/2*TAN(x*-1)^2) - LN(ABS(COS(x*-1)))` differs from INTEGRATE's value.

## Evidence (engine or test?)

- [0.64, 2.38] holds the pole of TAN(−x) at π/2, where TAN(−x)³ behaves as 1/(x − π/2)³.
- mpmath: the integral from 0.64 up to π/2 − ε tends to −∞ as −1/(2ε²), and the one from π/2 + ε to 2.38 to +∞, so
  the improper integral does not exist. The symmetric limit (principal value) exists and equals the text's
  F(b) − F(a) to every digit printed. Script: integrate each side up to π/2 ± ε with `mpmath.quad` at 40 digits, for
  several ε, symmetric and not.
- F' = f holds at the sampled point, so the text is a right antiderivative. The engine is unchanged.

So the check's verdict is the defect: `finiteAcross` samples f on a 41-point grid only, and the grid stepped over the
pole with every sample below `LARGEST_SAMPLE`, so INTEGRATE was compared across a divergent integral.

## What the check now asserts

f is moderate on the grid over [a, b], and again on finer grids around each peak of |f| (an end of the grid counts,
with its one neighbour): a pole between two grid points shows as a peak, so the two cells beside it are sampled again,
each time around the largest |f| of the last grid, `REFINEMENTS` times. A simple pole of small weight
passes `LARGEST_SAMPLE` within them; a bounded peak stays moderate and the interval is still checked.

This is a heuristic, not a proof that f is bounded. A pole that a larger smooth term hides, with no peak of |f| beside
it on the grid (`(3*x)^3 + 1/(x-3)` on [−3.9, 3.9], Codex round 1), and a pole of smaller weight still reach INTEGRATE,
as on main.

## Tests (`tests/engine/test_integrandGrid.ts`)

- The seed's body and interval pinned: f moderate at every grid point, the interval skipped, F' = f.
- Simple poles the first finer grids also step over are skipped: TAN(x) on the seed's interval, x^-1 on
  [−2.65, 0.29] (needs the fourth grid) and 0.5/(3*x) on [−3.93, 4] (needs the fifth).
- A pole beside a peak of |f| below the largest is skipped: (3*x)^2 + 1/x on [−3.93, 4] (Codex round 2).
- A pole where f is negative on both sides is skipped: -1/(x^2) on [−3.93, 4] (Codex round 3).
- A pole in the grid's last or first cell is skipped: (TAN(x))^3 on [−1.38, 1.59], either way round.
- Still checked: TAN(−x)³ on [0.64, 1.5], (TAN(x))^3 on [−1.38, 1.5], and the bounded interior peak 1/(x^2 + 1) on
  [−1, 1].
- A pole past a lower peak, where a finer grid's largest |f| is not its first peak, both ways round; an end and a
  peak below 1 followed on through the finer grids (Codex round 4).
- The grid itself: GRID + 1 points from a to b, an error or a value of size 10^6 refused at either end or inside.
