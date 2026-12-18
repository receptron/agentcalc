# fix: MSOLVE rounds a subnormal entry of X from its full-precision quotient (#105)

## Observed

Two seeds of "answers each entry of a diagonal system within one rounding, however far apart B's entries are" in
`tests/engine/test_msolveExact.ts` failed, each at an entry whose exact quotient is below the normal range:

- `MSOLVE_EXACT_SEED=371942`: one grid step from the correctly rounded quotient. Row equilibration takes the B
  entry below the normal range, so it is rounded there before the quotient is.
- `MSOLVE_EXACT_SEED=74104`: two grid steps from it. Another entry of the same column of R·B is past the largest
  number, so `solvedColumn` solves the column shifted down. The B entry is then rounded below the normal range on
  a grid coarser than the answer's, and the quotient is rounded on that grid too, before both are shifted back up.

The first sweep of the property, over consecutive seeds from zero, stopped before any seed that pairs a column
shifted down with a subnormal quotient: the pairing is rare, so the sweep's "never more than one step" was a
statement about the seeds it ran, not about the solver.

## Fix (solver)

`answeredColumn` (rightSideSolve.ts, pure) gives MSOLVE each column of X. When an answer entry is below the normal
range and some entry of the column of R·B is, at the chosen power of two, below that range or near enough above it
that its quotient may fall below it (`entriesNearBelowNormalAt`), those B entries are solved apart, at their own
power of two, where they stay normal, and the rest of the column is solved apart too. X's entries below the normal
range are taken from the two parts' sum where it is finite (`keptBelowNormal`, `summed`); every other entry is the
answer as before. So an entry in the normal range is the previous answer bit for bit by construction, and the
extra solves run only for a column that holds an entry below the normal range.

`summed` takes a part that is exactly zero before shifting back as absent, so a zero that only underflowed in
shifting back keeps its sign.

The pivot rule is not touched (#93).

## Test

- One rounding is a relative half unit, plus half the grid's fixed step below the normal range, where the
  quotient is rounded to full precision first and then onto the grid. The extra smallest number the test allowed
  before is gone: the solver no longer needs it.
- The bound is held on either side of the smallest normal number: an entry on the grid accepts itself and
  rejects one step; a value between steps accepts only the nearer step, except just below the normal range,
  where the relative half unit is itself near half a step.
- Both seeds' systems are pinned.
- `entriesNearBelowNormalAt`, `summed` and `keptBelowNormal` have their own cases in `test_rightSideSolve.ts`,
  including empty columns, infinities, NaN and signed zeros.

## Verified

A throwaway harness ran main's MSOLVE beside the new one over this file's diagonal generator and its general
generator, across many seeds. Normal-range entries are identical, and every diagonal entry is within the bound
above. The counts are in the PR.
