# Fix: empty text in a linear-program coefficient is #VALUE! (#92)

## Problem

`coefficientCell` in `src/engine/functions/linear-program-args.ts` returned 0 for `""` as well as for a blank
element. Empty text (`=""`, which ISTEXT calls text) in a coefficient of LINPROG, MILP, QUADPROG, NNLS or
LSQ.LINEAR was read as 0, where the function list says text is `#VALUE!`. MILP's integrality, read by the same
reader, took `=""` as 0 too.

## Settled question

A referenced blank cell does not reach this reader as `""`: `tableArg` reads it as 0, and a reader that keeps
blanks hands it over as the blank element. So the reader can tell the two apart, and the fix belongs in it.

## Fix

`coefficientCell` returns 0 for the blank element only. Every other string, `""` included, is `#VALUE!`.

## Out of scope

Bound cells (`boundValue`) still read `""` as no bound. `boundsArg` pads a single lower bound with `""` for "no
upper", so changing them needs the padding changed with it. That is a separate change, filed on its own.

## Verification

- `tests/engine/test_coefficientEmptyText.ts`: for each of the five functions, `=""` in a coefficient is `#VALUE!`
  and a blank cell is 0; an array constant holding `""` is `#VALUE!`. The empty-text cases fail on `main`.
- `tests/engine/test_linearProgramming.ts`: integrality reads the blank element as continuous and `""` as
  `#VALUE!`.
