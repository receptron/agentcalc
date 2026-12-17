# fix: an argument read as a reference is calculated once (#233)

## Problem

`referenced` (functions/workbook-info.ts) tells whether an argument is a reference before it calculates the value, and
the telling calculated parts of the argument:

- a choice's condition: `ISREF(IF(RAND()<0.2,1,2))` drew the condition while deciding the choice, then calculated
  the whole IF again;
- a LET it cannot inline: `LET(x,{1,2},2)` was calculated to decide, the value dropped, and calculated again;
- an error: a returned error value, a caught throw and a failed reference all read as one kind, so AGGREGATE read a
  computed k again after an error and answered from a later draw.

## Fix

- `readingThrough` (referenceThroughChoice.ts, pure) walks an argument as `referenceThrough` does, keeping what each
  step decided: the reference or error code it names, the one value a choosing call or LET answered while it was
  decided, or the argument a choice reached, left to calculate. `referenceThrough` is now that walk read for a
  reference only.
- `argumentReading` (chosenArgument.ts) supplies the steps; `referenced` reads through it and calculates at most the
  argument the choice reached, once.
- `referenced`'s error kind says whether the calculation returned the error. AGGREGATE keeps such an error as k; a
  failed reference or a thrown calculation is read again, as before.

## Scope

Every caller of `referenced` (AGGREGATE, CELL, FORMULATEXT / ISFORMULA, ISREF, SHEET, SHEETS, PHONETIC, GETPIVOTDATA)
reads the argument through it. A caller that reads the argument again afterwards (GETPIVOTDATA's data_field is read
in two places) is not changed here.

## Verification

- Old against new over generated arguments (choices, LETs, IFERROR / IFNA, IFS, SWITCH, INDEX, OFFSET, INDIRECT,
  XLOOKUP, values, errors, arrays, unknown sheets) through every caller, several seeds: answers differ only where the
  old code calculated the whole call and that evaluation disagreed with the argument the call chooses; each changed
  answer is the one the chosen argument gives.
- `tests/engine/test_referencedReadOnce.ts`: draw counts through a stub context for each caller; they fail on the old
  code. `tests/engine/test_referenceThroughChoice.ts`: `readingThrough` in both directions.
