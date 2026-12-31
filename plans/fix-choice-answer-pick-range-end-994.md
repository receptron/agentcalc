# fix: a range ending at a pick or a plain reference call in a choice's answer reads as the range for the aggregates (part of #994)

## Problem

With A1 = 1, A2 = 2 and A3 = 7, `=SUM(IF(TRUE,A1:IF(TRUE,A3),1))`, `=SUM(IF(TRUE,A1:CHOOSE(1,A3),1))`,
`=SUM(IF(TRUE,A1:INDEX(A1:A3,3),1))` and `=SUM(IF(TRUE,A1:OFFSET(A1,2,0),1))` answer `#VALUE!` where
`=SUM(IF(TRUE,A1:A3,1))` answers 10. #992 lets the aggregates read a chosen range chain as the range it bounds
(passingRangeChain.ts, `aggregateChosenOf`), but only where its call end is an IFERROR, IFNA or LET passing a
reference by its text; every other call end is read as one value, as on main.

## Rule (what is permitted)

The chain operands #992 permits gain two kinds (passingCall.ts `passesByText`):

- a pick: IF, IFS, CHOOSE, SWITCH, IFNA or IFERROR written against its bracket, given a count it takes (IFS in
  pairs), whose every argument is an A1-style cell on the grid, a logical, a whole number or such a pick
  (errorPassingPermit.ts `isPermittedPick`, the term rule #984's decided LET already uses, with no bound names);
- a plain reference call: INDEX of a plain reference at written whole numbers, OFFSET of a plain cell by written whole
  numbers, or INDIRECT of a quoted A1-style cell, each given a count it takes.

Both kinds are admitted only where the cell's own formula as written has exactly one range operator outside its
literals that is not plain (plain: a letter, digit or `$` on both sides and no call after it, as `A1:A3`), and the whole
argument around it (from the comma or call bracket before it to the comma or bracket
after it, a bracket that only groups being part of it) is the chosen chain the evaluator hands on, outer brackets
stripped from both and case aside (passingRangeChain.ts `writesChainAsRead`). The evaluator rewrites an operand before
the aggregate sees it (`IF(TRUE,+A3)` read as `IF(TRUE,A3)`, a LET name inlined), and a rewritten one would pass a
permit its written form fails. A substring search was found wanting repeatedly (a rewritten operand, a matching text
literal, a sign before the chain, a bracketed end beside an untaken sibling chain), so the rule states what it permits; it refuses some safe forms with it (a space
around `:`, a signed group). #992's catcher and LET ends keep their own path.

The chain is then resolved as the evaluator resolves a range written at the top level: choice ranges first, then
reference calls (`resolveReferenceCalls(resolveChoiceRanges(…))`, the order `withReferenceCallsResolved` takes), and
read as the range only where that is one plain reference. Everything else of #992 stands unchanged and is decided once
on the cell's own formula as written: only SUM, AVERAGE, MIN, MAX, COUNT, AND, OR and XOR read it, and only where the
cell's formula draws, samples and reads the clock nowhere, uses no defined name, writes at most one range operator
beside a call and calls nothing back (`cellFormulaAnswersAlike`). A pick in the chosen answer is in the branch taken,
and decides by written cells alone, so resolving it decides nothing the written range would not.

## Left out

- SUMIF, COUNTIF and the other readers handed a reference ahead of the call, and a call lifted over the choice
  (`ABS(IF(TRUE,A1:IF(TRUE,A3),1))`): as on main, for #992's reasons (a probe ahead of the call may not read the
  chain's end; the registry reads a lift from text alone). So this is part of #994.
- A pick deciding by anything but cells, logicals and whole numbers (`IF(A1=1,A3)`, a sheet-qualified cell, a
  bracketed argument, a name), an INDEX or OFFSET at a calculated or negative position, an INDIRECT of a calculated
  text: as on main.
- A pick whose condition holds an error, or one choosing no cell: the chain resolves to no one reference and reads as
  on main (for an error condition, that error, as the range written at the top level answers).
- A pick passing a cell that holds an error it does not catch (`A1:IFNA(A3,0)` with A3 `#DIV/0!`): passes nothing, as
  on main and as #992 leaves its catcher ends; passing an error-holding reference there is #841's.
- A chain the evaluator rewrote before the aggregate reads it (`+A3`, `@A3`, a LET name inlined), a signed chain or
  group, or one spaced otherwise than written: as on main.

## Verification

- `tests/engine/test_passingRangeChain.ts`: the permitted and refused operands in both directions.
- `tests/engine/test_passingRangeChain.ts` also pins `writesChainAsRead` both ways; `test_errorPassingPermit.ts` the
  pick permit.
- `tests/engine/test_choiceAnswerPickRangeEnd.ts`: the issue's formulas and each new end against the range written out;
  SUMIF, a lift, rewritten operands and refused forms as on main.
- A generated comparison of main and this branch over pick and reference-call ends, choosing calls, readers and
  sheets holding numbers, text, logicals, blanks and errors, each answer compared with the same range written at the top
  level: no formula answers otherwise than on main except where it now answers as that top-level range.
