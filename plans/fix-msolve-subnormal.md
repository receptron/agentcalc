# fix: MSOLVE answers a diagonal system by dividing (#105)

## Observed

Two seeds of "answers each entry of a diagonal system within one rounding, however far apart B's entries are" in
`tests/engine/test_msolveExact.ts` failed, each at an entry whose exact quotient is below the normal range:

- `MSOLVE_EXACT_SEED=371942`: one grid step from the correctly rounded quotient.
- `MSOLVE_EXACT_SEED=74104`: two grid steps from it.

In both, the small B entry is already below the normal range once its row is scaled (R·B, B with A's row
scaling), and another entry of the same column of R·B is past the largest number, so `solvedColumn` solves the
column shifted down a place. That shift makes the grid the small entry is rounded on coarser than the answer's,
and the quotient is rounded on that grid too, before both are shifted back up.

The first sweep of the property, over consecutive seeds from zero, stopped before any seed that pairs a column
shifted down with a subnormal quotient, so its "never more than one step" described only the seeds it ran.

## What was tried and dropped

Solving the small B entries apart from the rest of the column and summing the parts fixed both seeds, but review
found three cases it broke: in a coupled system two small terms that cancel beside a large one no longer cancel;
next to the smallest normal number the guards read the old, already rounded answer, so an entry there could still
be a step off; and a zero of B could lose its sign. Each was a consequence of splitting B, so the split is gone.

## Fix (solver)

`diagonalSolve.ts` (pure): `permutedDiagonalColumns` says, exactly, whether A is square with finite entries and one
nonzero entry in each row and each column (a diagonal with its rows shuffled), and where each row's entry is.
For such an A, `solveSystem` answers X by `permutedDiagonalSolution`: each entry is its B entry over its A entry,
one IEEE division, so it is the quotient rounded once, overflow and underflow included, signs of zero as division
gives them. No scaling is needed: the division is already the single rounding. A quotient past the largest
number is `#NUM!`, as before.

Every other A takes the previous path unchanged, bit for bit; the equilibration, decomposition and right-side
solving are untouched, and so is the pivot rule (#93).

Compatibility: a diagonal system's normal-range entries can change too, each only to the correctly rounded
quotient, where the old solve, at the column's power of two, rounded B's entry before dividing. The ChangeLog says so.

## Test

- The diagonal property's bound is one rounding: half a unit of the entry's size, or half the grid's fixed step
  below the normal range. It is held on either side of the smallest normal number: an entry on the grid accepts
  itself and rejects one step. The bound alone still admits a neighbour of the nearest entry that lies within it,
  and both neighbours of an exact half step, so every diagonal check (the pins and the generated property) also
  compares each entry with `Object.is` to B's entry divided by A's: one IEEE division is the contract.
- Pinned: both seeds' systems; review's two diagonal systems at the smallest normal number (an exact quotient one
  step below it, and one a third of a step past the next step above it); quotients exactly halfway between
  neighbours, answered as the even one, including half the smallest number (to zero, either sign) and a half step
  below the smallest normal number (up to it); a zero of B keeping its sign; and the coupled system whose small
  terms cancel, answering exactly what it answered before. A quotient of two numbers is exactly halfway between
  neighbours only below the normal range, so there is no such case among normal results.
- `test_diagonalSolve.ts` covers the detection (shuffled rows, -0 as zero, two entries in a row, a zero row, a
  column taken twice, not square, an infinity or NaN) and the division (placement, subnormal quotients, signed
  zeros, overflow, an empty row).

## Verified

A throwaway harness ran main's MSOLVE beside the new one over this file's diagonal generator and its general
generator, across many seeds: no difference at all for a system whose A is not a permuted diagonal; every diagonal
entry equal to its IEEE quotient; every changed entry closer to the exact quotient than main's, or as close. The
counts are in the PR.
