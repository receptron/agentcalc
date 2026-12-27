# fix: a choice of an OFFSET over a base writing no reference answers OFFSET's error at a range place (#814)

## Finding

`=COUNTIF(IF(TRUE,OFFSET(1/0,0,0),1),1)` counted 0; the OFFSET alone and its LET-bound form answer `#DIV/0!`.
A range place is read ahead for its error only where its argument is decided ahead (`rangeReadingOf`,
argumentReadAhead.ts), and `holdsOffsetOfCalculation` (referenceCalls.ts) refused every argument holding an OFFSET
whose base is a calculation, since read ahead such an OFFSET names no reference though evaluated it may
(`OFFSET(IF(TRUE,A1),0,0)`). The choice was then left to the reader, which counted the error as no cells.

## Fix

`holdsOffsetOfCalculation` no longer refuses a base that writes no reference (`answersNoReference`, drawnChoiceText.ts:
no cell, range, sheet, defined name, INDIRECT, LET or LAMBDA). Such an OFFSET answers its error whether read ahead or
evaluated, so the choice is decided ahead and its error answers, as the LET form's.

A base that may name a reference, or draws (`evaluatesAlike` still refuses a draw), is read as before; the drawing
form is #616's.

## Verification

- `tests/engine/test_choiceOffsetValueBase.ts`: the issue's rows; criteria and lookup readers × IF/CHOOSE choices ×
  bases writing no reference, each against the LET-bound form; bases naming a reference keep their reading. Red on main.
- A differential run of main against this branch (range-place readers × choices, LET, ranges ending at the OFFSET ×
  OFFSET bases of every kind): only bases writing no reference change, and each changed answer equals its LET form.
