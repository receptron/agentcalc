# fix: a reference call handed over as its reference calculates its arguments once (part of #579)

## Problem

A function's argument, or an array operand, that is a call answering a reference (`INDEX`, a choosing call, a LET) is
handed over as that reference (`argumentsAsReferences`, `referencedOperands` in `answeredReferences.ts`). Finding it
calculated the call's arguments once for the blank-cell probe (`blankChosenBy`) and again for the reference itself
(`chosenReferenceBy`); when no reference was found because finding it failed with an error (`INDEX(A1:A2,MAX(3))`), the
call was then calculated again by the function. `=SUM(INDEX(A1:A2,MAX(3)))` called MAX once per step, and a pick
that succeeded once per probe.

## Change

- `referenceAnsweredBy` finds each text's reference once (`foundOnce`) and hands that finder to both probes. The finder
  (`alikeReferenceOf`) already refuses a call that does not answer alike, so a draw is never kept.
- When finding the reference fails with an error code, that code is the argument handed over, so the function reads the
  error rather than calculating the call again. A call writing a `!` keeps main's reading: a pick on a sheet the
  workbook lacks fails the whole formula (`COUNT(INDEX(Nope!A1:A2,3))` is `#REF!`), where a written error is skipped.

## Verification

- `tests/engine/test_referenceCallReadOnce.ts`: MAX is called once for a pick inside and outside the range across SUM,
  LEN, `+`, `&`, COUNT, ISERROR, TEXTJOIN and SUMIF, and for a choice's decision; the missing-sheet pick still fails
  the formula. Each change, reverted alone, turns tests red.
- Old-vs-new differential over generated formulas (readers × reference and choosing calls that pick, fail, draw,
  name missing or other sheets, or take wrong argument counts, beside blank, error and text cells): no answer differs.

## Left open (#579)

- Error precedence: finding the reference reads the cells the call's deciding arguments read, ahead of the function's
  earlier arguments, so `=TEXTJOIN(NA(),FALSE,INDEX(A1:A2,A4))` in A4 is the own-cell loop's `#REF!` where
  `=TEXTJOIN(NA(),FALSE,A4)` is `#N/A`; `IF(A4,A1,A2)` there does the same. The loop is recorded by the read itself,
  so leaving it to the function needs a probe whose reads do not count.
- A pick of a blank cell still calculates the call once more for its own checks (`blankChosenBy`), and a choice whose
  decision fails without an error code (`CHOOSE(MAX(3),A1,A2)`) or an XLOOKUP that finds nothing is calculated again by
  the function.
