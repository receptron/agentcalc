# Fix: empty text in a linear-program coefficient is #VALUE! (#92)

## Problem

`coefficientCell` in `src/engine/functions/linear-program-args.ts` returned 0 for `""` as well as for a blank
element. Empty text (`=""`, which ISTEXT calls text) in a coefficient of LINPROG, MILP, QUADPROG, NNLS or
LSQ.LINEAR was read as 0, where the function list says text is `#VALUE!`. MILP's integrality, read by the same
reader, took `=""` as 0 too.

## Settled question

A referenced blank cell does not reach this reader as `""`. The coefficient tables are read by `tableArg`, which
reads a blank as 0, and a call result that keeps its blanks gives the blank element. So this reader can tell
the two apart, and the fix belongs in it. (The bounds are read differently: see below.)

## Fix

`coefficientCell` returns 0 for the blank element only. Every other string, `""` included, is `#VALUE!`.

## Out of scope

Bound cells (`boundValue`) still read `""` as no bound. There a referenced blank arrives as `""` too
(`cellGridKeepingBlanks` reads a direct reference with `keepBlanks: true`), and `boundsArg` pads a lone lower bound
with `""`. So a fix has to tell a referenced blank from empty text where the bounds are read, and change the
padding with it. Filed as #181.

## Verification

- `tests/engine/test_coefficientEmptyText.ts`: for each of the five functions, `=""` in a coefficient is `#VALUE!`
  and a blank cell is 0; an array constant holding `""` is `#VALUE!`. The empty-text cases fail on `main`.
- `tests/engine/test_linearProgramming.ts`: integrality reads the blank element as continuous and `""` as
  `#VALUE!`.
