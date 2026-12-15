# Fix: a bound cell holding empty text is #VALUE!, not no bound (#181)

## Problem

LINPROG, MILP, QUADPROG, LSQ.LINEAR, MINIMIZE and MINIMIZE.SCALAR read a bound cell holding `=""` as no bound.
The function list says a blank cell is no bound and other text is `#VALUE!`; `=""` is text (ISTEXT is TRUE).

A referenced blank cell and a cell holding `=""` both reach the bound readers as `""`, because the reference
read with blanks kept writes a blank as `""`.

## Fix

- `emptyTextAsError(grid, emptyText)` (pure, `emptyTextAsError.ts`): the cells at the places where a reference
  holds empty text, in reading order, become `#VALUE!`.
- `referenceEmptyTextAsError(args, context, index, grid)` (`table-args.ts`) applies it to a reference argument.
  Where empty text stands comes from the criteria read (`getCriteriaRangeCells`), which already tells the two
  apart. Any other argument's grid is returned as it is.
- LINPROG/MILP/QUADPROG's bounds, LSQ.LINEAR's bounds, MINIMIZE's bounds and MINIMIZE.SCALAR's one-cell interval
  ends go through it before their readers.

The readers themselves are unchanged. A `""` written in the formula keeps meaning a blank written there, which is
no bound: `MINIMIZE(…, "", "inf")`, `MINIMIZE.SCALAR(…, "", 1)` and `{"", 5}` as LINPROG's bounds are pinned by
existing tests. The same goes for padding a lone lower bound with "no upper".

Scope: MINIMIZE and MINIMIZE.SCALAR are included because LINPROG's documentation says it reads bounds "as
`MINIMIZE` reads bounds", and they read a referenced `=""` the same way. A call that passes a cell's empty text on
(`TAKE(A1:B1, 1)`) answers plain `""`, which the readers take as a blank written in the formula, as before.

## Verification

- `tests/engine/test_boundEmptyText.ts`: each function with `=""` in a bound cell is `#VALUE!`, and with a blank
  it gives its old answer. It also covers empty text beside a blank in one range, MINIMIZE.SCALAR's interval
  ends, and a `""` written in the formula staying no bound. `emptyTextAsError` is covered directly.
- Differential run: generated bound cells (blank, numbers, `"inf"`, text, `=""`, errors, logicals, formulas)
  through every entry point and argument shape, including calls and literal `""`, on `main` and on this
  branch. Every answer that differs is `#VALUE!` on this branch, and every one of those cases has a referenced
  cell holding empty text.
