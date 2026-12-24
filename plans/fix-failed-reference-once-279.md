# fix: AGGREGATE's k naming a failed reference is read once (part of #279)

## Problem

`referenced` (functions/workbook-info.ts) reads an argument as a reference. When a reference call (INDEX, OFFSET,
INDIRECT) or a choice names an error code, the reading marked the error as not `returned`, so AGGREGATE's array form
(functions 14 to 19) calculated k again from the call. A draw inside the call was drawn again, and the answer came from
the second draw: with A1:A4 = 1..4, `=AGGREGATE(14,4,A1:A4,INDEX(A1:A4,IF(RAND()>0.2,9,1)))` answered 4 where the
first draw picked row 9, and drew twice.

## Fix

- `scalarReferenceCall.ts` (pure): `failsAlikeAsValue` permits one INDEX or OFFSET call over a reference or union written
  on the formula's sheet (a calculated one, or one naming a sheet, decides its own error first), or one INDIRECT call, whose arguments past
  the reference (INDIRECT's all) are each surely one value: every name in it a single cell or a logical value, no
  range, sheet, spill, union or table. Such a call lifts over none of them, so calculated as a value it answers the
  error it named. Anything else (a call over a range or an array, a LET, a choice) is read again as before; this
  rejects some safe calls on purpose.
- `namedAreas` (functions/workbook-info.ts) marks the error such a call named as `returned`, so AGGREGATE keeps it as
  k. A thrown calculation and a reference to a sheet the workbook lacks are still read again.

## Verification

- Old and new AGGREGATE compared over every function number, several options and k from failing and succeeding
  INDEX, OFFSET and INDIRECT calls (positions as numbers, ranges, arrays and calls), choices, LETs, missing sheets and
  error codes, with and without a further reference argument, none drawing: no difference over those shapes.
- `tests/engine/test_failedReferenceReadOnce.ts`: one draw and the first draw's answer for INDEX, OFFSET, INDIRECT and
  INDEX's area (these fail on main); CHOOSE already drew once on main; the answers of lifted calls and LETs are pinned.
- `tests/engine/test_scalarReferenceCall.ts`: the permitted forms, and the refused ones.

## Left out

- A catcher around the failed call (`IFERROR(INDEX(A1:A4,IF(RAND()>0.2,9,1)),RAND())`) still draws more than once:
  the catcher's reading is another path.
- Cases 1 (a condition answering an array) of #279 stays open.
