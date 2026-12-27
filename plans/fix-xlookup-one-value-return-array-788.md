# fix: XLOOKUP answers a one-value return array as one cell (#788)

## Finding

`returnedAt` (`xlookup.ts`) read the return array through the raw range reader, which finds no cells in a text that
is no range, so a return array that is one value and no reference (`XLOOKUP(1,A1,5)`, `XLOOKUP(1,A1,SUM(B1))`,
`XLOOKUP(1,{1},1)`) matched and then answered #N/A. `{5}` already answered 5.

## Scope

- XLOOKUP's return array only; the lookup array was read as one cell by #776.
- Unlike #776's lookup array, a value a choice, catcher or LET decides (`IF(A1=1,5)`, `CHOOSE(1,5,6)`, `IFNA(5,0)`) is
  included: the reading takes the value the evaluator's own read of the argument kept, so the decision is not calculated again (measured with a counting IF, CHOOSE, IFNA and RAND, alone
  and under SUM). The lookup array's exclusion came from XLOOKUP's reference picker calculating ahead under an
  aggregate; the picker leaves a return array that is no reference to ordinary evaluation, so it does not read one.
- Only a value whose reading calculates nothing is read: the value the evaluator read ahead and kept for the
  argument (`keptTableOf`, the read-ahead map the handler's own readers serve kept values from), or a value written as
  a literal (only numbers, quoted text, logicals, brackets and array constants: a permitted grammar, so no call, name, reference or sheet can hide in it), which is how a draw the evaluator settled before the call
  reaches the handler. Anything else answers #N/A as before: a draw left unsettled, a callback, a Database call or a
  chart (`readKeeping` refuses to keep them), a choice holding OFFSET of a calculation (`holdsOffsetOfCalculation`), a
  catcher over a bracketed reference (read as a reference). Gating on the text instead was tried over review rounds
  1-3 and each round found a form that passed the gate and was calculated again. A settled literal is read for itself,
  not from the map, so it does not depend on another argument written the same (round 4), and a kept value is taken only
  for a text written once among the arguments, as one written twice may have been kept for the other place (round 5). The lookup array's reader
  has the Database/chart double calculation on main, filed as #824.
- A return array left out, a reference, a union or a range chain is read as before.

## Change

- `xlookup.ts`: where the range reader finds no cells in the return array, `oneValueReturned` reads an argument written
  as a value as the one-cell table the evaluator kept for it (blank elements kept), #N/A past it and where none was kept.

## Verification

- A throwaway harness ran XLOOKUP over generated lookup values, lookup arrays (cells, ranges, values, array constants,
  choices, catchers), return arrays (values, calculations, choices, catchers, LET, references, ranges, unions, range
  chains, missing sheets, spills, left out) and match modes, under SUM, COUNTA, ISBLANK, ISREF, ROWS, LET and TYPE, on
  origin/main and on this branch. Every changed answer was #N/A on main (or its TYPE, 16), and each equals the answer
  with the array constant of the return array's value in its place.
- `tests/engine/test_xlookupOneValueReturnArray.ts` goes red on main.
