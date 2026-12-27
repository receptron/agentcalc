# fix: a range ending at an INDEX picked by a drawn choice is read as the reference it picks (part of #823)

## Finding

With a choosing call and a draw in the formula, `resolveReferenceCalls` (referenceCalls.ts) leaves an INDEX range end
unresolved ahead (`readsAheadBesideChoice`), rightly: reading a draw ahead could change which draw each occurrence
takes. The aggregate's reader (`argumentValues`, `countaOf` in functions/statistical.ts) then does not take
`A1:INDEX(…)` for a reference and evaluates it, so the range's cells come back as a table that `scalarOf` turns into
`#VALUE!`, and COUNTA counts that one error.

## Change (design settled with Codex on the issue and in the PR's round 2)

- `indexRangeEnds.ts` (pure): whether an argument is one range chain waiting on calls that are each an INDEX call
  written alone picking from a reference or union written in it, each area bounded, its positions answering no table
  (`picksWrittenReference`), and where the first stands. Such a call always names a reference or an error.
  `READS_INDEX_ENDS` lists the readers of range values this applies to. `liftsOverPositions` moves here from
  referenceCalls.ts unchanged; `wholeChainAwaitingCall` is added to rangeOperands.ts.
- `withIndexEndsRead` (evaluator.ts), at the call, before lifting and every read ahead, in one pass: for a listed
  reader that reads its arguments and none of whose arguments names a missing sheet, each argument `indexRangeEndCalls`
  permits with at most one INDEX end that may draw, up to the first other argument that may draw, is written as the
  reference its INDEX calls pick, left to right (`indexCallReference`, joined by `joinedAtRangeOperator`), sheets named
  and the chain bounded as the evaluator does. Every end of a chain is read, a failed one too, so a later end's draw is
  taken in its turn; the first failure is then the argument, as its error code. The call goes on from there as rewritten
  (`callReadOn`), its kept values rekeyed (`carryReadAheadThroughRewrite`), so siblings keep their order and the
  call is parsed once. Every reader path (the served grid, text counts, the error order, a lift) then reads one plain
  reference.

## Left out (follow-ups, one family each)

- An argument after one that may draw, a call with an argument naming a missing sheet, and a chain with two ends that
  each may draw (their order is the evaluator's own to settle): read as before.
- Other readers of a range argument (resolving at every call would change lazy choices such as `IF(FALSE,R,…)`): COUNTIF/SUMIF and the lookups, SUBTOTAL/AGGREGATE, AND/OR/CONCAT/TEXTJOIN, the
  table and matrix readers, the cash-flow readers.
- OFFSET and INDIRECT range ends, and choosing calls as range ends.
- INDEX over a whole column or row (`A1:INDEX(A:A,…)`): the whole reference is cut to the data before the call is
  read, so a calculated position past the data answers #REF! where the written one does not; unchanged here.

## Verification

- `tests/engine/test_indexRangeEndDrawnChoice.ts`: the issue's rows, both draw directions; every listed reader against the range with the decision written as its value, over a number, a blank, a formula's "", numeric
  text; draw order with a draw before and after, two occurrences, a nested INDEX, siblings drawing after; the reader list pinned by name; chains bounded and
  sheet-named as written; failed picks and a missing sheet; every listed reader against the written form; TREND, the
  `A` forms with a formula's "", the error order of `LARGE` and a lifted `LARGE`, each in one draw.
  Red on main.
- `tests/engine/test_indexRangeEnds.ts`: the predicate in both directions.
- `test_indexAreaReadOnce.ts` pinned the `#VALUE!` this fixes; it now pins the written form's answer.
