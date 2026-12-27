# fix: XLOOKUP and XMATCH search a one-value lookup array as one cell (#776)

## Finding

A lookup array that is one value and no reference (`XLOOKUP(1,1,B4,99)`, `XMATCH(1,A1+0)`) was searched as no cell:
`lookupCells` read it through the raw range reader, which answers no cells for a text that is no range. `{1}` and HAS
already read such a value as one cell, and `arrayShape` already gives it one row and one column.

## Scope

- XLOOKUP and XMATCH: the value is searched as one cell, as its array constant is.
- MATCH, VLOOKUP and HLOOKUP are left as they are. Excel's recording (`lookup-error-order-excel.json`, formulon
  `match_scalar_lookup_array`) answers `MATCH(1,1,0)` with #N/A and `MATCH("c3","c3",0)` with #VALUE!, which
  `lookupWrittenTable.ts` encodes. The issue's expected answer for MATCH was inferred, and the recording contradicts it.
- A one-value lookup array a choice, LET or reference call decides (`IFNA(A2,0)`, `IF(A1=1,2)`) is read as before.
  Reading it in the function calculates the decision again after the evaluator's own reading of it, and under an
  aggregate XLOOKUP's picker would calculate it ahead (`test_xlookupPickedLookupArray.ts`); both need the reading
  that reuses the decision which #784 asks for, so the case is added there.
- XLOOKUP's return array written as one value (`XLOOKUP(1,A1,5)`) is read by another reader and is filed as #788.

Decided with Codex: no recording exists for XLOOKUP or XMATCH; public notes report Excel 365 answering 1 for
`XMATCH(1,1)` and `XLOOKUP(1,1,1)`.

## Change

- `lookupReading.ts`: `isOneValueLookupArray` (one value, no reference, no range chain with a computed end, not
  left out, not a union, not decided by a choice, LET or reference call);
  `lookupCells` reads such an argument as a 1×1 table through `getCalledTableKeepingBlanks`, the reader `{1}` takes,
  so a blank element stays a blank cell and a kept reading is not calculated again.
- `xlookup.ts`: `lookupArrayBounds` gives such an array the bounds of one cell, read without calculating it, where the
  picked reference (`pickedArgument`) and the matching line of a two-dimensional return range (`returnedAt`) need
  the lookup array's direction.

## Verification

- A throwaway harness ran XLOOKUP, XMATCH, MATCH, VLOOKUP, HLOOKUP, LOOKUP and HAS over generated lookup values, lookup
  arrays (literals, calculations, catchers, LET, choices, references, range chains, errors, lambdas, array constants),
  return arrays and modes, alone and under SUM, ISREF, COUNTA, ROWS and LET, on origin/main and on this branch. Every
  changed answer is XLOOKUP or XMATCH over a one-value lookup array no choice decides, and each equals the answer with the array constant
  of its value in its place.
- `tests/engine/test_xlookupOneValueArray.ts` goes red on main, and its array-constant test goes red without
  `lookupArrayBounds`.
