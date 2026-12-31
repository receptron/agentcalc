# fix: the spill-candidate scan reads a range ending at an IF or CHOOSE decided by a written value (part of #1021)

## Problem

With A1:A3 = 1, 2, 3 and B1 `=C2`, C1 `=IFERROR(1/0,A1):A2` spills 1, 2, but B1 reads 0, where with C1 `=A1:A2` it
reads 2. The same holds for any `IF`, `IFS`, `CHOOSE`, `SWITCH`, `IFERROR` or `IFNA` ending a range (`=IF(TRUE,A1):A2`,
`=A2:CHOOSE(1,A1)`). With A3 `=C2+10`, C1 `=A2:IFERROR(A3,A1)` spilled 2, 10 and A3 showed 10, where `=A2:A3` reports
the loop (`#REF!` in C1 and A3).

## Cause

`sheetSpills.ts` decides from the formula's text (`arrayOperands`) which cells may spill. The evaluator replaces a
choosing call beside `:` by the cell it passes (`choiceRanges.ts`), so the range may spill, but the scan sees a call that
answers no table beside a single cell, so the cell is no candidate: a read of a cell it spills into does not calculate it
first, and a loop through its table goes unnoticed.

## Why narrow

A candidate is calculated early, before a read reaching where it may spill, and counts as pending until then. A
candidate that then spills nothing still moved its calculation: it can commit a competing table first, take a draw
that an undone probe repeats, or make an untaken branch sketch a cell as blank (review round 1). Whether a choosing call
passes a reference is known only once it is calculated. A catcher may pass its first cell's error and no reference,
depending on where it stands (review round 3). So only an `IF` or `CHOOSE` decided by a written value is read as a
candidate, and the grammar lists what is permitted: anything else reads as on main, some safe forms included.

## Change

`src/engine/rangeEndChoices.ts` `isSureRangeEndFormula`, over the formula as written: letters, digits, `$`, `:`, `,`
and brackets only; one range, perhaps bracketed, of two ends, each a grid cell or a call, perhaps bracketed, at least one
a call; the two ends name different cells, compared by column and row. A call is `IF` decided by a written logical or
whole number, or `CHOOSE` by a written whole number in range, every choice a grid cell, the name against its bracket.
A decider must be a number held exactly.

`sheetSpills.ts` `candidacyOf` marks such a cell a `"rangeEnd"` candidate. It is calculated before a read reaching where
it may spill and counts as pending as any candidate, but `spillsMayReach` (behind `writtenValuesOnly`) leaves it out, so
every permit asking whether a box holds only written values decides as on main.

Otherwise such a cell is scheduled as its range written out: where main's early probe or pending status moves an
unrelated answer for `=A1:A2` (a competing table's winner, a blank sketch, a draw), it moves it the same way here.

## Left out (part of #1021)

Every catcher (`IFERROR`, `IFNA`), so the issue's examples, a range inside another call, a decider that is a cell or a
calculation, `IFS`, `SWITCH`, whitespace, an intersection, a sheet-qualified cell, and an operation around the range
read as on main.

## Tests

`tests/engine/test_rangeEndChoices.ts`: the predicate in both directions and on a deeply grouped formula, a read of the
spill and a loop through it, a `writtenValuesOnly` reader answering as on main, accepted forms scheduled as their
written range, and refused forms answering as on main.
