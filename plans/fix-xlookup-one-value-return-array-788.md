# fix: XLOOKUP answers a one-value return array as one cell (#788)

## Finding

`returnedAt` (`xlookup.ts`) read the return array through the raw range reader, which finds no cells in a text that
is no range, so a return array that is one value and no reference (`XLOOKUP(1,A1,5)`, `XLOOKUP(1,A1,SUM(B1))`,
`XLOOKUP(1,{1},1)`) matched and then answered #N/A. `{5}` already answered 5.

## Scope

- XLOOKUP's return array only; the lookup array was read as one cell by #776.
- Unlike #776's lookup array, a value a choice, catcher or LET decides (`IF(A1=1,5)`, `CHOOSE(1,5,6)`, `IFNA(5,0)`) is
  included: the reading goes through `getCalledTableKeepingBlanks`, which takes the value the evaluator's own read of
  the argument kept, so the decision is not calculated again (measured with a counting IF, CHOOSE, IFNA and RAND, alone
  and under SUM). The lookup array's exclusion came from XLOOKUP's reference picker calculating ahead under an
  aggregate; the picker leaves a return array that is no reference to ordinary evaluation, so it does not read one.
- Only a value calculating again cannot change is read (`isWrittenValue`): every name in it one the evaluator's
  read-ahead keeps a value for (`keepsValue`, so no bare callback such as `MAP(A1,B1,RANDBETWEEN)`) and every call in it,
  a range end's included, answering alike and drawing no chart (`callsOnlyPureFunctions`). A draw, the clock, a
  callback, a Database call or a chart is left as before. Such a value is read here through
  `getCalledTableKeepingBlanks`, which would calculate it again where the read-ahead kept nothing (a DSUM, a draw left
  unsettled behind a sheet-qualified operand); a draw the evaluator settled before the call (`RAND()+5`) reaches the
  handler as its value and is read. The lookup array's reader has the Database/chart double calculation on main, filed
  as #824.
- A return array left out, a reference, a union or a range chain is read as before.

## Change

- `xlookup.ts`: where the range reader finds no cells in the return array, `oneValueReturned` reads an argument written
  as a value calculating again cannot change as the one-cell table it answers (blank elements kept), #N/A past it.

## Verification

- A throwaway harness ran XLOOKUP over generated lookup values, lookup arrays (cells, ranges, values, array constants,
  choices, catchers), return arrays (values, calculations, choices, catchers, LET, references, ranges, unions, range
  chains, missing sheets, spills, left out) and match modes, under SUM, COUNTA, ISBLANK, ISREF, ROWS, LET and TYPE, on
  origin/main and on this branch. Every changed answer was #N/A on main (or its TYPE, 16), and each equals the answer
  with the array constant of the return array's value in its place.
- `tests/engine/test_xlookupOneValueReturnArray.ts` goes red on main.
