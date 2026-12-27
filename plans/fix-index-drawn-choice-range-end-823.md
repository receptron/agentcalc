# fix: a range ending at an INDEX picked by a drawn choice is read as the reference it picks (part of #823)

## Finding

With a choosing call and a draw in the formula, `resolveReferenceCalls` (referenceCalls.ts) leaves an INDEX range end
unresolved ahead (`readsAheadBesideChoice`), rightly: reading a draw ahead could change which draw each occurrence
takes. The aggregate's reader (`argumentValues`, `countaOf` in functions/statistical.ts) then does not take
`A1:INDEX(…)` for a reference and evaluates it, so the range's cells come back as a table that `scalarOf` turns into
`#VALUE!`, and COUNTA counts that one error.

## Change (design settled with Codex on the issue)

- `indexRangeEnds.ts` (pure): whether an argument is one range chain waiting on a call whose operands are each a
  reference or an INDEX call written alone picking from a reference or union written in it, its positions answering no
  table, each area bounded (`picksWrittenReference`), and where the first stands. Such a call always names a
  reference or an error.
  `liftsOverPositions` moves here from referenceCalls.ts unchanged; `wholeChainAwaitingCall` is added to rangeOperands.ts.
- `rangeEndsWritten` (evaluator.ts) writes each such call, left to right, as the reference it picks
  (`indexCallReference`, joined by `joinedAtRangeOperator`), then names sheets and bounds the chain as the evaluator
  does for a written chain. A failure is written as its error code; one at a missing sheet the call refuses whole is thrown, as
  `failureAsValue` does for the reader's own evaluation.
- The function context carries it as `rangeEndsWritten`; `argumentValues` and `countaOf` read an argument through it
  where they reach the argument, so the draw is taken in the argument's turn, once, and the existing reference reads
  (`getFilledRangeValues`, `countFilledCells`) read the picked reference.

## Left out (follow-ups, one family each)

- Other readers of a range argument: COUNTIF/SUMIF and the lookups, SUBTOTAL/AGGREGATE, AND/OR/CONCAT/TEXTJOIN, the
  table and matrix readers, the cash-flow readers.
- OFFSET and INDIRECT range ends, and choosing calls as range ends.
- INDEX over a whole column or row (`A1:INDEX(A:A,…)`): the whole reference is cut to the data before the call is
  read, so a calculated position past the data answers #REF! where the written one does not; unchanged here.

## Verification

- `tests/engine/test_indexRangeEndDrawnChoice.ts`: the issue's rows, both draw directions; every aggregate of the
  family against the range with the decision written as its value, over a number, a blank, a formula's "", numeric
  text; draw order with a draw before and after, two occurrences, two drawn ends, a nested INDEX; chains bounded and
  sheet-named as written; failed picks and a missing sheet.
  Red on main.
- `tests/engine/test_indexRangeEnds.ts`: the predicate in both directions.
- `test_indexAreaReadOnce.ts` pinned the `#VALUE!` this fixes; it now pins the written form's answer.
