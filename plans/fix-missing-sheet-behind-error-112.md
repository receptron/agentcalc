# Fix: a missing sheet in a later argument is masked by an earlier error (#112)

## Problem

A direct reference to a sheet the workbook lacks is the call's `#REF!` whatever the other arguments hold, but only
where the handler reads it (`failsWhole` in the evaluator). A handler that stops at an earlier argument's error never
reads it, so `=ROUND(NA(),Missing!B1)`, `=COUNTIF(NA(),Missing!B1)`, `=MATCH(NA(),Missing!B1)` and
`=INDIRECT(NA(),Missing!B1)` answered `#N/A` while `=SUM(NA(),Missing!B1)` and `=CORREL(A1:A2,Missing!B1:B2)` answered
`#REF!`. A sweep over every registered function split them roughly in half.

## Decision (Codex consult)

Options: (A) check every argument before the handler runs, (B) check after it answers an error, (C) leave the read
rule as is. Chosen: B, with the arguments a call reads only when needed left out. B never turns a value into an error (the early read of #437 aside),
so a fallback that is not needed keeps its answer (`=IFNA(XLOOKUP(1,D!A1,D!B1,Missing!B1),42)` is 42). The choosing
calls keep their pinned lazy rule (`=IF(FALSE,SUM(Nope!A1:A2),9)` is 9), so the issue's `=IF(NA(),Missing!B1)` stays
`#N/A`. Operators and element-by-element calls read their operands in turn, a separate path: a follow-up issue.

## Change

- `src/engine/pieceByPieceCalls.ts`: `readsArgumentWhenNeeded(name, place)`, the existing lists of calls and places
  read only when needed, shared with the scan that holds them back.
- `src/engine/missingSheetPrecedence.ts`: `missingSheetBehindError` (pure), `refuseMissingSheetBehind` and
  `answeredAheadOfMissingSheet`, which checks an error answered or thrown.
- `src/engine/evaluator.ts`: the handler's answer, the range-place error read ahead and the logical refusal go through
  the check.
- `src/engine/referenceCalls.ts`: an OFFSET, INDIRECT or TRIMRANGE resolved ahead to an error, and INDEX read as a
  reference, go through the same check; so do a refusal of an empty argument and the logical refusal.
- `src/engine/functions/chosenArgument.ts`: a call that picks an argument (XLOOKUP, TAKE, DROP) is not picked ahead
  when a missing sheet stands where it always reads, so it answers inside another call as it does alone (#437). This
  is the one change that can turn a value into `#REF!`: `=SUM(XLOOKUP(3,A1,Missing!B1,5))` was 5.

## Tests

`tests/engine/test_missingSheetPrecedence.ts`: the pure rule both ways, the engine's answers for the issue's calls and
the lazy places, and a generated check that a call with a missing sheet where it always reads answers no other error.
Old and new were run side by side over generated calls of every function (outside XLOOKUP's early read): every
changed answer was an error that became `#REF!` with a missing sheet among the arguments. A table answer is answered
and read element by element, the order of #434, so the generated check holds only a one-value answer to the rule.
