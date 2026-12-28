# fix: XLOOKUP and XMATCH search a one value a choice answers as one cell (#889)

## Problem

`lookupReading.ts` `isOneValueLookupArray` left out every lookup array `mayNameReference` says may name a reference
(`IF`, `IFS`, `CHOOSE`, `SWITCH`, `IFERROR`, `IFNA`, `LET`, `INDEX`, `OFFSET`, `INDIRECT`, …), so a choice that answers a
value, not a reference, was read through the range reader and searched as no cell: `=XLOOKUP(2,IF(A1=1,2),B4,99)` was 99
where `=XLOOKUP(2,A2*1,B4,99)` is 40. A choice that answers a reference is handed to the handler as that reference
(`answeredReferences.ts` `callArgumentsAsReferences`), so one still written as a call answers a value, or was not decided.

## Change

Stated as what is permitted: a lookup array written as one value (no argument left out, no union, no table) that may
name a reference is searched as one cell holding its value only where it answers alike when calculated again
(`referenceCalls.ts` `answersAlikeAhead`: no draw, clock or workbook function, none handed by name), so the pick under
an aggregate may calculate it; the call alone searches the value the evaluator read ahead for it (`readAheadTableOf`).
A choice that draws, or writes a missing sheet (`IF(TRUE,2,Missing!A1)`, read from its text as `#REF!`), reads as before.

## Left out

- A choice the evaluator cannot decide from its text (a chart in its condition) is read twice at its range place by the
  call alone, once for the reference it names and once for its value. Under an aggregate the pick now reads it once, so
  `test_xlookupPickedLookupArray.ts` asserts the aggregate reads it no more often than the call alone. Filed as #911.
- Such a lookup array is calculated again after a declined pick, beside a lookup value written alike, and under
  `ROWS`, as the same one value written without the choice is on main: #914.

## Tests

`tests/engine/test_xlookupOneValueArray.ts`: each choice and catcher answering a value, alone and under SUM, for XLOOKUP
and XMATCH; choice forms in the array-constant equivalence over modes, return arrays and readers; a choice holding a
draw read once.
