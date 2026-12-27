# fix: a whole-argument reader reads a choice a literal decides as the argument it chooses (part of #279)

## Finding

A reader of one whole argument over a choice nested in IF or CHOOSE that a literal decides drew the inner choice's
decision twice and answered from the second draw, where the inner choice written alone draws once:
`=SINGLE(IF(TRUE,IF(RANDARRAY(1,A2)<0.2,1,2),0))`. The reader's scope was opened on the outer text, so what deciding the
inner choice kept for its own calculation was dropped. #751 fixed the list readers; moving the scope inside `chosenOf`
was rejected there because a second occurrence spelled alike could take the first one's table.

## Fix

- `literallyChosenArgument` (functions/literalChoice.ts, pure): the argument IF or CHOOSE, written as one call with name
  and bracket adjacent and taking its registered arguments, picks by a written literal. It shares `literalBranch` with
  `literallyChosenReference`, so it reads TRUE, FALSE and unsigned numbers as IF does and CHOOSE's index as written digits.
- `readerArgument` (chosenArgument.ts): follows such calls while they choose one, and answers the chosen text only where
  it is a choice whose decision may hand its tables on; otherwise the argument as written. Nothing is evaluated to decide.
- The reader reads, scopes and calculates that text in place of its argument: SINGLE and `@`, ROW, COLUMN, ROWS, COLUMNS,
  AREAS, TRIMRANGE, COUNTA (each argument), COUNTBLANK, the `referenced` readers (ISREF, ISFORMULA, FORMULATEXT, SHEET,
  CELL, PHONETIC, GETPIVOTDATA, SHEETS), and AGGREGATE's k for functions 14 to 19. AGGREGATE's references for functions 1 to 13
  are read as written (`referencedAsWritten`), as before, and function 3 hands them to COUNTA read as written
  (`countaAsWritten`). Grouping brackets around a chosen argument are dropped before it is tested, as `chosenReading`
  drops them.

## Left out (still under #279)

- An inner choice answering a written reference (`IF(RANDARRAY(1,A2)<0.2,A1,A2:A3)`) is held at the formula root only
  where a reader reads it before answering; under a literal IF it is not held, so every reader, list readers included,
  still draws it twice. That needs the root scan in heldDecisions.ts to follow a literal choice, a separate change.
- IFS, SWITCH and text or signed conditions are not followed: the shared literal rule does not read them.

## Checked

- Old (main) against new over generated readers, inner choices and outer wrappers, with RANDARRAY and RAND scripted:
  every literal wrapper over a value-answering handing choice answers and draws as the choice alone; every other wrapper,
  every non-volatile inner and every direct argument answers and draws as main. The harness is in the session scratchpad,
  not committed, as half of it is main's code.
- `tests/engine/test_decidingOperandsReadOnce.ts`: the property (literal wrapper reads as the chosen choice alone) over
  the readers, and main's answers pinned for wrappers that are not followed. `tests/engine/test_literalChoice.ts`:
  `literallyChosenArgument` in both directions. Each reader's change, reverted alone, turns a test red.
