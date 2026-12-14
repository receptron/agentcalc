# A referenced blank bound cell is no bound (#39)

`=LINPROG({1}, , , , , A1:B1)` with A1 and B1 blank answered 0, 0, where `{"-inf","inf"}` answers #NUM!.
docs/functions.md says a blank is no bound, for LINPROG / MILP and for MINIMIZE alike.

## Cause

The bounds were read with `tableArg`, which turns a reference's blank cells into 0 before the bound reader sees
them. MINIMIZE.SCALAR read each end with `evaluateFormula`, which does the same for a one-cell reference.

## Fix

- LINPROG and MILP read the bounds table with `cellGrid`, which keeps a reference's blanks.
  c, A and b still read blanks as 0, as documented.
- MINIMIZE / MAXIMIZE read each side's bounds with `cellGrid`.
- MINIMIZE.SCALAR / MAXIMIZE.SCALAR read an end that is a reference to one cell through the grid, so a blank
  stays blank; any other end is evaluated as before.

## Tests

- LINPROG / MILP: a blank pair is #NUM! as the literal no-bound pair is; one blank cell as the lower bound;
  a blank lower and a numeric upper.
- MINIMIZE: blank bound cells answer as no bounds; MINIMIZE.SCALAR with blank ends runs as with none, and a
  blank end next to a number answers as `"-inf"` / `"inf"` there.
- The same tests run against main without the fix fail.
