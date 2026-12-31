# fix: a LET deciding a well-written call beside `:` answers its decided cell holding an error (#984)

## Finding

With A1:A5 = 1..5 and B3 `=1/0`, `=ROWS(LET(x,IF(TRUE,B3,A1),x):A5)` and `=ROWS(LET(x,IFNA(B3,A1),x):A5)` answered
#DIV/0! where `=ROWS(B3:A5)` answers 3. A LET deciding a call (`letReference`, writtenLetEnd.ts) is kept only where the
LET's answer agrees with its decided cell's, and `answersAgree` reads every error as disagreeing. #981 left equal errors
out there: the decision reads `IF (`, an inner `LET (` or an IF / IFS / SWITCH given a count it does not take as a call,
where the evaluator answers an error of the call's own writing, which may equal the cell's.

## Fix

A fail-closed permit, decided once from the cell's formula as written (errorPassingPermit.ts `writesCallsAsTaken`):
where #981's cell-level permit (`passesErrorsAround`) already holds, a LET deciding a call may let equal errors agree
only when that LET, as the cell's formula writes it, names every call against its bracket and gives every call a count
it takes (`callsTakeTheirCounts`, IFS in pairs). The decision then reads the calls the evaluator reads, so an equal
error is the decided cell's. Everything outside the permit reads as on main: strict agreement.

The permit reaches the reader as `passesDecidedErrors` beside `passesErrors`; `letPassed` uses it for a decided LET and
keeps `passesErrors` for a plain-reference LET.

## Verification

- `tests/engine/test_errorHoldingRangeEnd.ts`: the issue's formulas and the other choosing calls answer as the reference
  written; the spaced and miscounted shapes from #981's review do not; the generated check now writes decided LETs too.
- Old against new over generated formulas (decisions, spaced and miscounted calls, spaced LETs, readers in and outside
  the permit, either side of `:`): every changed answer equals the reference written out, and no spaced form changed.
