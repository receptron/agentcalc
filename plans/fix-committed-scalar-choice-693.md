# fix: a choice decided by a draw keeps the blank it picks under ISBLANK and its siblings (part of #693)

## Problem

`ISBLANK(IF(RANDBETWEEN(1,1),A11,RAND()))` with A11 blank answered FALSE where
`LET(d,RANDBETWEEN(1,1),ISBLANK(IF(d,A11,RAND())))` answers TRUE. A choice whose decider draws is held (its decider
drawn once, the picked cell kept) only when every answer answers alike (`heldDecisions.ts` `decisionShaped`); a drawing
answer in a branch not taken vetoes the hold, and the choice is then evaluated as a value, so the picked blank reads as 0.
CHOOSE, IFS and SWITCH the same, and every information function reading its argument through `inspectedArg`
(information.ts: the IS functions, `N`, `T`, `TYPE`) reads it the same way.

## Contract

Settled on the issue: a picked answer is evaluated once per evaluation, at its normal position. An unread branch is
never evaluated.

## Fix

`src/engine/committedChoice.ts` (pure; evaluation and argument counts injected) reads a choice written in one of the
permitted forms, and nothing else:

- IF, IFS, CHOOSE or SWITCH, whole, taking its count of arguments;
- its decider draws and reads nothing else (`drawsOnlyNumbers`: RAND() and RANDBETWEEN of plain numbers joined by
  binary operators with plain numbers);
- each answer is one cell on the grid (perhaps on a sheet, perhaps bracketed) or a value written or such a draw, and at
  least one answer is a cell;
- every other argument (a SWITCH case, a later IFS condition) is written as one value.

It decides the choice once with the handlers' own outcome functions (`choiceOutcome.ts`), and answers the cell it picks,
or the value it picks evaluated once, or the value the call answers instead. `inspectedArg` (information.ts) asks it
first: a picked cell is inspected as if written in the choice's place, so a blank one is blank. It is local to the call,
so it applies also where the formula-wide held decisions are vetoed (a formula writing `#REF!` or `INDIRECT`, or nested
past Excel's limit); `test_drawnDecisionHeld.ts` pinned main's reading of ISBLANK there and now pins the LET answer.

Any other text is read as before, so this is an increment: an INDEX answer, a name spelled past the grid, a range
answer, a decider reading cells and the other function families keep their reading (the rest of #693, #680).

## Checked

- `tests/engine/test_committedChoice.ts`: the inline forms against their LET-bound decider in answer and draws, drawn
  answers drawn once, near misses unchanged; the pure reader in both directions with what it evaluated.
- Mutations: dropping the wiring, or reading a picked cell as a value, turns tests red.
- Generated differential against main (`ISx(choice)` beside `LET(d,decider,ISx(choice))`, with missing-sheet and
  off-grid answers and an IFERROR catcher around it): every changed row equals the LET form in answer and draw count.
  This holds for a standalone inspection; inside an aggregate (`SUM(ISBLANK(…))`) the inline form answers as the direct
  `SUM(ISBLANK(A11))` while the LET form does not (#868).
- A choice naming a sheet the workbook lacks, anywhere, is no such choice: the missing-sheet probe fails it before its
  decider is drawn, as on main.
