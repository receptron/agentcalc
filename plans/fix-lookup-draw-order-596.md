# fix: MATCH, VLOOKUP, HLOOKUP and XMATCH draw a drawing table in written order (closes #596)

## Problem

A lookup reads its options (MATCH's match type, VLOOKUP's and HLOOKUP's column or row and range_lookup, XMATCH's
modes) before the table it searches. When the table argument draws (`IF(RAND()<t,{1;2},{2;1})`) and an option after it
draws too (`0*RAND()`), the option took the first draw and the table the second, where the same arguments bound by
LET in written order draw the table first. The range settlement ahead of the call already reads the table first when
the lookup value is no call; with a call there (`ABS(1)`), or for XMATCH at all, it did not.

## Change

- `functions/drawnArgumentOrder.ts`: `drawnArgumentReading` reads an argument the evaluator keeps as a draw for the
  call (`drawnArgumentKeys`, the same rule the evaluator's readers keep by) through the context's keeping reader, so
  its first reading is the draw every later reading takes. An argument the call does not keep is left alone: reading it
  ahead would draw it once more.
- `lookup.ts` `writtenValues`: in its left-to-right pass over the arguments after the lookup value, a table argument
  (not written in place) is read there, so MATCH, VLOOKUP and HLOOKUP draw in written order. Errors keep their
  precedence: a failure read there is kept and raised where the table was read before.
- `xlookup.ts` `xmatchHandler`: reads the kept drawing arguments in written order after the lookup value, ahead of its
  modes. XLOOKUP already reads its arrays' shapes before its modes.

## Left out

- A later argument holding a drawing `INDEX` call is drawn ahead of the call by another route, for SMALL and INDEX as
  well as the lookups: #659.

## Verification

- `tests/engine/test_lookupDrawOrder.ts`: MATCH, VLOOKUP, HLOOKUP and XMATCH with a drawing table and each drawing
  option, against the LET form; every row is red on main's source.
- A call drawing nothing takes no new reading: `drawnArgumentKeys` is empty and the reading does nothing.
