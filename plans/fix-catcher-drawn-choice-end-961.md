# fix: a catcher or choosing call over a range ending at a drawn choice decides it once (#961)

## Problem

With A1:A5 holding 2, 5, 7, 11, 13, `=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,99)` decided its condition twice, where
`=LET(r,RAND(),IFERROR(IF(r<2,INDEX(A1:C2,1,1)):A3,99))` and the same choice passing a written reference
(`IF(RAND()<2,A1)`) decide it once. The same held for IFNA, and for IF, IFS, CHOOSE or SWITCH reading such a range as a
deciding argument.

Cause: the choice passes a call that may answer a table (INDEX, TAKE), so the scan in `arrayExpression.ts` counts the
choice as an array operand of the catcher, though it stands as a range end. The lift (`evaluator.ts` →
`evaluateCallOverArrays`) calculated it once to see its shape, found one value and no range, and fell back to the
catcher's own reading. That reading asks for the whole argument (`IF(…):A3`), which the lift never kept, so it read the
argument again through `choiceRanges.ts` and decided the choice a second time.

## Change

Permitted, and nothing else (`drawnChoiceEnds.ts` `readsDrawnChoiceEnds`, pure): the call is IFERROR, IFNA, IF, IFS,
CHOOSE or SWITCH, given an argument count it takes, naming no sheet, written as the cell's whole formula
(`standsAsWholeFormula`, a logical's spelling aside); and every operand the lift found is a drawn choice ending a range
beside one cell:

- the operand's argument, brackets aside, is the choice and one cell joined by `:` in either order, the choice
  bracketed or not, no space beside `:`;
- the choice is an IF, IFS, CHOOSE or SWITCH, every call in it touching its bracket and given a count it takes, whose
  first argument calls RAND or RANDBETWEEN and nothing else (cells, numbers and logicals beside), and whose other
  arguments answer alike.

Such a call is not probed (`arrayEvaluation.ts` `evaluateCallOverArrays` answers null at once, through `liftedOnce.ts`
`readsChoiceEndsItself`): it reads its arguments itself, as it does the same choice passing a written reference, which
the lift never finds. Anything else is probed as on main.

## Answers

The rows the rule reaches keep main's answer, except where the choice's range holds the formula's own cell and the
chosen argument is a table (`IF(RAND()<2,INDEX(A1:B2,0,1)):C1`): main's lift answered the catcher's fallback there,
and the formula now answers the loop's error, as its LET form and the chosen argument written in place do.

## Left out

- A call read as a piece of a larger formula (`SUMPRODUCT(IFERROR(…))`, a LET around the catcher): its probe is kept.
- A chosen argument that draws, a decider reading anything but RAND, RANDBETWEEN, cells and literals, a range whose
  other end is no plain cell, and a formula naming a sheet: probed as before.
- Shapes the probe was not alone in deciding again draw less than on main but more than their LET form, as the same
  range under `SUM` does or worse: a chosen OFFSET, and a decider reading the formula's own cell (`RAND()<C1`).
- An own-cell slice chosen with a third argument (`IF(RAND()<2,TAKE(A1:C2,1,1),A4)`) now draws as under `SUM`; its LET
  form answers otherwise and draws less, a difference #960 left alike for `SUM`.

## Tests

`tests/engine/test_drawnChoiceEnds.ts`: the issue's rows against their LET form; generated readers × range shapes ×
drawn choices × passed INDEX and TAKE, iterating or not, drawing as the LET form and answering as the same choice
passing the cell it picks written; refused shapes reading as before; `readsDrawnChoiceEnds`, `isDrawnChoice`,
`endsRangeBesideCell` and `standsAsWholeFormula` both ways.
