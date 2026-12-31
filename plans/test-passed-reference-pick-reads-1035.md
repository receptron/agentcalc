# test: the passedReference reading suite refuses a drawing pick's deciding argument (#1035)

## Symptom

`PASSED_REFERENCE_SEED=864115 yarn tsx --test tests/engine/test_passedReferenceReading.ts` fails:
`IFNA(IF(7,RAND()),B2) evaluates 7`. The seed changes on every run, so the failure is intermittent.

## Engine or verdict?

The verdict. `passedReference.ts` reads a catcher's drawing first argument that is a pick (an IF, IFS, CHOOSE or
SWITCH, #989) by deciding its deciding arguments once each, as its handler does, then reading the argument it picks.
`7` is IF's deciding argument. The suite permits plain references, plain LETs, texts holding RAND and texts that
answer a value by their grammar; a written value (`7`), a bracketed cell (`(B2)`) and a nested pick
(`IF(Sheet2!A1,B2)`) are none of these, so any seed that draws such a pick fails.

Checked against the formula with the reference written in place, on the engine (sheet of passedReferenceSheet.ts):

- `SUM(A1:IFNA(IF(7,RAND()),B2))` and `SUM(A1:IF(7,RAND()))` both answer #VALUE!; so does the LET form
  `SUM(A1:LET(x,IF(7,RAND()),IFNA(x,B2)))`, and `ROWS(…)` of each.
- `SUM(A1:IFNA(IF(7,B2,RAND()),C3))` answers what `SUM(A1:B2)` does; `IFERROR(IF("x",B2,RAND()),C3)` what
  `SUM(A1:C3)` does; `IFNA(IF(IF(NA(),B2),RAND()),C3)` and `IFERROR(IF(IF(1/0,B2),RAND()),C3)` what `SUM(A1:C3)` does.
- A nested deciding pick counted with a counting function: the catcher form reads its core no more often than the
  same formula with IF in the catcher's place.

The engine is unchanged.

## What the suite now asserts

An evaluated text is permitted as before, or when it is an argument of the pick a catcher's first argument is, or of a
pick among those arguments at any depth. Which argument decides and which is picked depends on values, so an argument
that neither decides nor is picked is permitted too; `test_passedReferencePick.ts` pins the order of reads.

## Tests (`tests/engine/test_passedReferenceReading.ts`)

- The seed's call pinned, with the other shapes the same rule refused on other seeds (a bracketed cell, a nested
  pick, a pick choosing a pick): the exact reads where every text answers 0, then 1.
- A pick's argument is permitted only inside a catcher's first argument: not in its second, not under an IF outside
  a catcher, not inside another call in the first.
