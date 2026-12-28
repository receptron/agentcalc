# fix: a choice of an OFFSET over a base writing no reference answers OFFSET's error at a range place (#814)

## Finding

`=COUNTIF(IF(TRUE,OFFSET(1/0,0,0),1),1)` counted 0; the OFFSET alone and its LET-bound form answer `#DIV/0!`.
A range place is read ahead for its error only where its argument is decided ahead (`rangeReadingOf`,
argumentReadAhead.ts), and `holdsOffsetOfCalculation` (referenceCalls.ts) refused every argument holding an OFFSET
whose base is a calculation, since read ahead such an OFFSET names no reference though evaluated it may
(`OFFSET(IF(TRUE,A1),0,0)`). The choice was then left to the reader, which counted the error as no cells.

## Fix

`holdsOffsetOfCalculation` no longer refuses a base that writes no reference alike (`writesNoReferenceAlike`:
`answersNoReference` — no cell, range, sheet, defined name, INDIRECT, LET or LAMBDA — with no draw and no name
handed to a helper), in a text that hands no name to a helper and names no sheet (no `!` outside its texts and written errors). The
handed-name rule is stated as what is permitted: a name standing alone must be TRUE, FALSE or a cell, since what
another runs (`RANDBETWEEN`, a sampler, a workbook LAMBDA) cannot be told from its name.
Such an OFFSET answers its error whether read ahead or evaluated, so the choice is decided ahead and its error
answers, as the LET form's. OFFSET's own reading of its base for its error (`offsetReading`) takes the same bases, so
a nested choice (`OFFSET(IF(TRUE,1/0,1),0,0)`) answers too.

Left as on main:

- a base that may name a reference;
- a base that draws (the drawing form is #616's), and any text handing a name to a helper, which `evaluatesAlike` does
  not see and which read ahead would run again;
- a text naming a sheet: `COUNTIF(IF(TRUE,OFFSET(1/0,0,0),Missing!A1),1)` stays 0. Its LET form is `#REF!`, as is the
  same choice of `1/0`, but the same choice of `INDEX(1/0,1)` is `#DIV/0!` on main: a reference call's missing-sheet
  precedence at a range place is its own question.

## Verification

- `tests/engine/test_choiceOffsetValueBase.ts`: the issue's rows; criteria and lookup readers × IF/CHOOSE choices ×
  bases writing no reference (nested choices included), each against the LET-bound form; a drawn choice and a drawn
  criteria against the LET form, with draw counts; bases naming a reference, a handed draw and a sheet keep main's
  reading. Red on main. Removing each of the three text conditions, or the nested-base reading, turns a test red.
- A differential run of main against this branch (range-place readers × choices, LET, ranges ending at the OFFSET ×
  OFFSET bases of every kind): only bases writing no reference change, and each changed answer sampled equals its LET form. Where the base is itself an INDEX of a calculation (`OFFSET(INDEX({1},1,2),0,0)`) the LET-bound form reads the INDEX differently, so the comparison there is with the OFFSET alone (`=OFFSET(INDEX(1/0,1),0,0)` is `#DIV/0!`, pinned).
