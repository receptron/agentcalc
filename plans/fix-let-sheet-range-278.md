# fix: a name bound to a reference on another sheet, beside ':' (#278)

## Problem

`=LET(x,Sheet2!A1,SUM(x:B2))` on sheet S sums Sheet2!A1:B2, where Excel answers #VALUE!: x is a cell of Sheet2 and
B2 a cell of S. A name bound to a reference is written into the calculation as its text (nameBinding.ts), so `x:B2`
becomes the one range `Sheet2!A1:B2`. Written directly, `(Sheet2!A1):B2` already answers #VALUE!.

## Fix

- `boundTextInPlace` (src/engine/boundReferenceText.ts, pure): a bound text that is a sole reference naming a sheet is
  written bracketed where the name stands beside the range operator (`standsBesideRangeOperator`, past spaces).
  The engine already reads a bracketed sheeted operand as its own operand, so a range within one sheet still joins.
- `substituteName` passes whether each use stands beside `:`; LET and LAMBDA both bind through it.

## Checked

- Old against new over generated LET and LAMBDA formulas (bound texts on either sheet, written, quoted, absolute,
  INDEX- and IF-answered, whole lines; uses on either side of `:`, spaced, bracketed, alone, as intersection and
  union): every change is a sheeted reference beside `:` now #VALUE!.

## Left as it is

- A name read as a column beside another name or a sheeted cell (`x:y`, `x:Sheet2!B2`) answers as on main: whether
  such a pair is two names or a column range is a separate question.
- Defined names are not part of this change.
- A name bound to a reference on a sheet the workbook lacks answers beside `:` as its bracketed form
  `(Absent!A1):B2` already does on main (#VALUE!, where main read the name as `Absent!A1:B2`, #REF!). Whether a
  bracketed missing sheet should answer #REF! first is a question for the bracketed form itself.
