# Fix: a bound cell holding empty text is #VALUE!, not no bound (#181)

## Problem

LINPROG, MILP, QUADPROG, LSQ.LINEAR, MINIMIZE and MINIMIZE.SCALAR read a bound cell holding `=""` as no bound.
The function list says a blank cell is no bound; `=""` is text (ISTEXT is TRUE) that is not a number, so not a
bound.

A referenced blank cell and a cell holding `=""` both reach the bound readers as `""`, because the reference
read with blanks kept writes a blank as `""`.

## Fix

- `getRangeGridCells(range)` (range reading, on the function context): `getRangeGrid`'s grid and the places
  where the reference holds a formula's empty text, from the one read the criteria read already makes, so a
  bound range is read once, as before.
- `emptyTextAsError(grid, emptyText)` (pure, `emptyTextAsError.ts`): the cells at those places, in reading order,
  become `#VALUE!`.
- `cellsEmptyTextAsError(args, context, index, read)` (`table-args.ts`) reads a reference argument that way and
  any other argument with `read`, as before. LINPROG/MILP/QUADPROG's bounds, LSQ.LINEAR's bounds and MINIMIZE's
  (and MAXIMIZE's) bounds read through it. MINIMIZE.SCALAR's (and MAXIMIZE.SCALAR's) one-cell interval ends read
  through `referenceCellsEmptyTextAsError(arg, context)`, the same step for one reference.

The readers themselves are unchanged. A `""` written in the formula keeps meaning a blank written there, which is
no bound: `MINIMIZE(…, "", "inf")`, `MINIMIZE.SCALAR(…, "", 1)` and `{"", 5}` as LINPROG's bounds are pinned by
existing tests. The same goes for padding a lone lower bound with "no upper".

Scope: MINIMIZE and MINIMIZE.SCALAR are included because LINPROG's documentation says it reads bounds "as
`MINIMIZE` reads bounds", and they read a referenced `=""` the same way. A call that passes a cell's empty text on
(`TAKE(A1:B1, 1)`) answers plain `""`, which the readers take as a blank written in the formula, as before. IF
or CHOOSE answering the reference itself (`IF(TRUE, A1:B1, 0)`) is the reference, as elsewhere, so `#VALUE!`.

## Verification

- `tests/engine/test_boundEmptyText.ts`: each function with `=""` in a bound cell is `#VALUE!`, and with a blank
  it gives its old answer. It also covers empty text beside a blank in one range, MINIMIZE.SCALAR's interval
  ends, IF and CHOOSE answering the reference against a call answering a table, MAXIMIZE, and a `""` written in
  the formula staying no bound. `emptyTextAsError` is covered directly.
- Differential run: generated bound cells (blank, numbers, `"inf"`, text, `=""`, errors, logicals, formulas)
  through every entry point and argument shape, including calls and literal `""`, on `main` and on this
  branch. Every answer that differs is `#VALUE!` on this branch, and every one of those cases has a referenced
  cell holding empty text.
