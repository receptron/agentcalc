# fix: AGGREGATE's k naming a failed reference is read once (part of #279)

## Problem

`referenced` (functions/workbook-info.ts) reads an argument as a reference. When a reference call (INDEX, OFFSET,
INDIRECT) or a choice names an error code, the reading marked the error as not `returned`, so AGGREGATE's array form
(functions 14 to 19) calculated k again from the call. A draw inside the call was drawn again, and the answer came from
the second draw: with A1:A4 = 1..4, `=AGGREGATE(14,4,A1:A4,INDEX(A1:A4,IF(RAND()>0.2,9,1)))` answered 4 where the
first draw picked row 9, and drew twice.

## Fix

- `namedAreas` marks an error code a reference call or a choice named as `returned`: calculating that call as a value
  answers the same error, so it is the value k is read as. A thrown calculation and a reference to a sheet the
  workbook lacks are still read again.
- AGGREGATE's comment states the rule.

## Verification

- Old and new AGGREGATE compared over every function number, several options, failing and succeeding INDEX, OFFSET,
  INDIRECT, choices, LETs, missing sheets, error codes, arrays of positions and an extra reference argument, none
  drawing: no difference.
- `tests/engine/test_failedReferenceReadOnce.ts`: one draw and the first draw's answer for INDEX, OFFSET, INDIRECT,
  INDEX's area and CHOOSE; the non-drawing answers kept. The drawing cases fail on main.

## Left out

- A catcher around the failed call (`IFERROR(INDEX(A1:A4,IF(RAND()>0.2,9,1)),RAND())`) still draws more than once:
  the catcher's reading is another path.
- Cases 1 (a condition answering an array) of #279 stays open.
