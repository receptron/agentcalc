# Fix: empty text in a bound is #VALUE!, wherever it comes from (#181)

## Problem

The function list says a blank, `"inf"` / `"-inf"` or a value at or beyond ±1E+308 is no bound, and other text is
`#VALUE!`. #202 made a referenced cell holding `=""` `#VALUE!`, but empty text from anywhere else still read as no
bound: a `""` written in the formula (`LSQ.LINEAR(1,-2,"")`, `{"",5}` as LINPROG's bounds,
`MINIMIZE.SCALAR(f,"",1)`) and a cell's `=""` passed on by a call (`TAKE(A1:B1,1,1)`). The coefficients already
read every `""` as text (#92), so the bounds were the odd ones out.

The bound readers took `""` for a blank because a reference's grid gives a blank cell as `""`, and the lone-lower-bound
padding used `""` for "no upper".

## Fix

- `boundBlank.ts` (pure): `isBlankBound(cell)` is a blank element or null, never `""`;
  `referenceBlanksMarked(grid, emptyText)` turns each `""` of a reference's grid that is not at a recorded empty-text place into a blank element.
- `table-args.ts`: `referenceCellsBlanksMarked` / `cellsBlanksMarked` replace the readers that turned referenced
  empty text into `#VALUE!`. A reference is read with its blanks marked (from `getRangeGridCells`, or from
  `getRangeGrid` alone where a context lacks it); any other argument as before. A call already answers a blank
  element for a blank cell and `""` for empty text, so it needs nothing.
- `boundValue` (LINPROG, MILP, QUADPROG, LSQ.LINEAR) and MINIMIZE's `boundCell` (MINIMIZE, MAXIMIZE and the
  .SCALAR forms) take a bound as blank through `isBlankBound`; `""` falls through to text, `#VALUE!`.
- The lone-lower-bound padding, a missing pair side and MINIMIZE's one-value fallback use a blank element.
- `emptyTextAsError.ts` goes: nothing else read it.

Scope: every reader of a bound that decides "blank is no bound". INTEGRATE / INTEGRATE2 / ROOT limits are a
different rule (a blank cell is 0, not no limit) and are left as they are; so is MINIMIZE's reading of numeric
text and logicals in a bound, which differs from LINPROG's.

## Verification

- `tests/engine/test_boundEmptyText.ts`: every function with empty text from a referenced cell, a literal, an array
  literal entry and a call; blanks from a reference, a call and a mixed range; the pure functions both ways.
- Existing tests that used `""` for "no bound" now use `"-inf"` / `"inf"` or expect `#VALUE!`.
- Differential run (not committed): generated bound cells and literals through every entry point and argument
  shape, on `main` and on this branch. Every answer that differs is `#VALUE!` here and reads empty text; no case
  that reads empty text keeps a non-error answer; no case without empty text changes.
