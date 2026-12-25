# fix: MATCH, VLOOKUP, HLOOKUP and XMATCH draw a drawing table in written order (closes #596)

## Problem

A lookup reads its options (MATCH's match type, VLOOKUP's and HLOOKUP's column or row and range_lookup, XMATCH's
modes) before the table it searches. When the table argument draws (`IF(RAND()<t,{1;2},{2;1})`) and an option after it
draws too (`0*RAND()`), the option took the first draw and the table the second, where the same arguments bound by
LET in written order draw the table first. The range settlement ahead of the call already reads the table first when
the lookup value is no call; with a call there (`ABS(1)`), or for XMATCH at all, it did not.

## Change

- `functions/drawnArgumentOrder.ts` `tableReadInPlace`: when the table argument is a table a call answers that may
  answer anew (a draw, a workbook function, a draw handed to a helper), it is read at its place through the
  called-table reader, the one the lookups read such a table through, and the context answers the lookup's later
  reading of that text with this one reading; a failure it threw is thrown again there, so the error a call answers
  is unchanged. It is read there only when a later argument may answer anew too, since only then can the order differ.
  Any other table is left to the lookup's own reading.
- `lookup.ts`: MATCH, VLOOKUP and HLOOKUP read their lookup value, then take that context for everything after it.
- `xlookup.ts` `xmatchHandler`: the same, ahead of its modes. XLOOKUP already reads its arrays' shapes before its modes.

A first version read only the arguments the evaluator keeps as draws (`drawnArgumentKeys`); a table drawing through
a LET of its own is not kept there, and reading kept options ahead could put them before an unkept one (review round 1).

## Left out

- A later argument that is a call answering a table read as one value (`INDEX(…)`, a one-cell `SORT(…)`) is drawn
  ahead of the call by the lift probe, for SMALL and INDEX as well as the lookups: #659.
- A lookup over an array of lookup values is taken element by element: MATCH's array rewrite calculates the match
  type ahead, and each element calculates the table and options again: #575.
- A draw called through a name `LET` binds it to, or a callback in brackets, is not seen as a draw by the shared
  detection, so neither the table nor an option written so counts as answering anew: #670.
- A table of local `LAMBDA` calls counts as answering anew, as a workbook function's call does, so it may be read in
  place before a failing option: the answer is the same, the table is calculated once more.
- A lookup answering an earlier argument's error calculates nothing after it, so draws there are not taken where `LET`
  takes them: #665.

## Verification

- `tests/engine/test_lookupDrawOrder.ts`: MATCH, VLOOKUP, HLOOKUP and XMATCH with a drawing table (a choice, and a
  choice bound by a LET inside it) and each drawing option, against the LET form, red on main's source; XMATCH's two
  modes stay in order; the table call is read once, drawing or not, and not ahead when no later argument may answer
  anew; the errors main answers where an option's error and the table's compete, a drawing option's error over a table failing early, and the table's own failure where the
  option is valid (red if the failure is not thrown again).
