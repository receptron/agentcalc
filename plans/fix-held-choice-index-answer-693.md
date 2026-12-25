# A held drawn choice may answer INDEX of a written reference (part of #693)

## Problem

`heldDecisions.decisionShaped` holds a choice decided by a draw only when one of its answers is a reference written
on the grid. `=ISBLANK(IFERROR(IF(RANDBETWEEN(1,1),INDEX(A11,1),0),RAND()))` writes `INDEX(A11,1)` there, which
answers A11 but is no written reference, so the choice was not held and the picked blank read as 0 (FALSE), where
`LET` binding the decider answers TRUE from the same one draw.

## Rule

An answer counts as a written reference also when it is `INDEX` of a reference written on the grid (on a sheet or
not) with one or two positions (two or three arguments in all), each written as a whole number (`INDEX(A11,1)`,
`INDEX(A11:B12,2,1)`). Such a call reads nothing that may answer anew, so it answers alike and keeps every other check
`decisionShaped` makes. It is held exactly as a written reference is: a position past the reference answers its error
(`INDEX(A11,2)` is #REF!), a zero position an area, as `LET` binding the decider answers. A shape a written reference
also holds differently from `LET` (an earlier draw inside an expression, a decider that may choose a union or a
function) is tracked on its own issue, not narrowed here. A
position that is computed, fractional or negative, an array or union as the reference, a name past the grid, or an
area number keeps main's path.

## Scope

Only the IFERROR row of #693. Answers that draw and the workbook-function row stay open there: the design consult
on #693 found no design that reads a picked drawing answer once and still matches `LET`, which reads it again.

## Tests

`tests/engine/test_drawnChoiceIndexAnswer.ts`: the issue's row and siblings keep the picked blank from one draw;
answers and draws equal `LET` binding the decider (IF, CHOOSE, a sheet-qualified reference, a draw before the
choice, a whole column, a text join); the spans held for accepted and turned-away INDEX forms.
