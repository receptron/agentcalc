# fix: a range ending at an INDEX picked by a drawn choice is read as the reference it picks (part of #823)

## Finding

With a choosing call and a draw in the formula, `resolveReferenceCalls` (referenceCalls.ts) leaves an INDEX range end
unresolved ahead (`readsAheadBesideChoice`), rightly: reading a draw ahead could change which draw each occurrence
takes. The aggregate's reader (`argumentValues`, `countaOf` in functions/statistical.ts) then does not take
`A1:INDEX(…)` for a reference and evaluates it, so the range's cells come back as a table that `scalarOf` turns into
`#VALUE!`, and COUNTA counts that one error.

## Change (design settled with Codex on the issue and in the PR's round 2)

- `indexRangeEnds.ts` (pure): `soleIndexEnd`, whether an argument is one range chain naming no sheet that ends at one
  INDEX call written alone picking from a plain reference written in it (a union or bracketed one is read already as
  one cell, drawing there), each area bounded, its positions answering
  no table (`picksWrittenReference`), and that call answers alike with positions naming no range and calling only scalar functions (a nested reference
  call there resolves to a range the reader lifts over), or its positions call one `RAND` or `RANDBETWEEN`
  beside scalar functions only, with no reference, array or other name (a logical literal included) in them, (so nothing there is evaluated twice). Such a call always names a reference or an error, draws at most once, and no
  other operand of the chain can fail ahead of it. `READS_INDEX_ENDS` lists the readers of range values this applies
  to. `liftsOverPositions` moves here from referenceCalls.ts unchanged; `wholeChainAwaitingCall` is added to
  rangeOperands.ts.
- `withIndexEndsRead` (evaluator.ts), at the call, before lifting and every read ahead, in one pass: for a listed
  reader that is the cell's whole formula (`isCellFormula`; a piece may be evaluated once per element of an enclosing
  lift), reads its arguments, none of whose arguments names a missing sheet or writes a logical literal (`writesLogical`: the evaluator respells it,
  so the call would no longer read as the whole formula), and whose arguments left unread call
  only draws and number functions (`standsBesideReadEnds`; a reference call or choice is read otherwise beside a read
  end), and only an argument the reader reads as a range (`readsRangeAt`: the first for LARGE and its kin), each argument `soleIndexEnd`
  permits, up to the first other argument that may draw, is written as the reference its INDEX call picks
  (`indexCallReference`, joined by `joinedAtRangeOperator`), sheets named and the chain bounded as the evaluator does;
  a failed pick as its error code. The call goes on from there as rewritten (`callReadOn`), its kept values rekeyed
  (`carryReadAheadThroughRewrite`), so siblings keep their order and the call is parsed once. Every reader path (the
  served grid, text counts, the error order, a lift) then reads one plain reference.

## Left out (follow-ups, one family each)

- An argument after one that may draw, a call with an argument naming a missing sheet, a chain naming a sheet, with two
  INDEX ends, or whose drawing end holds another reference call, a LET, a LAMBDA or more than one draw: read as before
  (the evaluator's own order of picks, draws and sheet errors decides there).
- Other readers of a range argument (resolving at every call would change lazy choices such as `IF(FALSE,R,…)`): COUNTIF/SUMIF and the lookups, SUBTOTAL/AGGREGATE, AND/OR/CONCAT/TEXTJOIN, the
  table and matrix readers, the cash-flow readers.
- OFFSET and INDIRECT range ends, and choosing calls as range ends.
- INDEX over a whole column or row (`A1:INDEX(A:A,…)`): the whole reference is cut to the data before the call is
  read, so a calculated position past the data answers #REF! where the written one does not; unchanged here.

## Verification

- `tests/engine/test_indexRangeEndDrawnChoice.ts`: the issue's rows, both draw directions; every listed reader against the range with the decision written as its value, over a number, a blank, a formula's "", numeric
  text; draw order with a draw before and after, two occurrences, siblings drawing after; the left-out shapes and failing picks pinned to main's answers and draws;
  the reader list pinned by name; chains bounded as written; every listed reader against the written form; TREND, the
  `A` forms with a formula's "", the error order of `LARGE` and a lifted `LARGE`, each in one draw.
  Red on main.
- `tests/engine/test_indexRangeEnds.ts`: the predicate in both directions.
- `test_indexAreaReadOnce.ts` keeps its `#VALUE!` pin for a drawn union area: unions are left as before (the earlier
  single-cell pass draws for them first).
