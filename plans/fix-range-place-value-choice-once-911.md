# fix: a choice at a range place answering only written values is calculated once (part of #911)

## Finding

`=XMATCH(1,IF(LEN(SPARKLINE({1,2}))=0,1,2))` calculated the choice twice where `=XMATCH(1,IF(…)+0)` calculates it once.
The call's range-error reading (`computedRangeError`, rangeArguments.ts) first asked `referenceOf` for the reference the
choice names, which decides it, then read it for its value (decided ahead, kept for the call), which decides it again.

## Rule (stated as what is permitted)

`answersWrittenValueDrawingNothing` (writtenValueChoice.ts, pure; the registry is injected through
`registeredBuiltIns.ts`): a number, logical, double-quoted string or error literal, or a well-formed IF or CHOOSE
(argument count both well-formed and registered) whose every answer is one, bracketed or not. The choice decides by one
decider; the whole text answers alike (`evaluatesAlike`), is written plainly (`isWrittenPlainly` from
drawnChoiceText.ts: no sheet, range, spill, `$`, `@`, bracketed name, name run on from a number, spaced call or call
inside an array constant), and writes no name but references, logical words and calls to built-ins other than LET,
LAMBDA, database functions (their criteria cells' formulas may draw, as `keptCall` in computedRangeReads.ts
holds) and functions that read an argument as a range (`readsRangeArguments`). A decider that draws or hands a function on by name
(`REDUCE(A1,{100},RANDBETWEEN)`) is refused: the probe calculates the decider too.

For such a text decided ahead, `computedRangeError` reads its value first. A value that is no error is no range error
whatever the probe would name, so the probe is not asked. A value that is an error is checked against the error the
probe names, as before, so an engine failure in a decider (`IF(ABS(),1,2)`) and a missing sheet behind the chosen error
answer as on main.

The one cost: a decider failing with an engine failure is calculated once more each time the choice is read (its value,
then the probe failing on it), so at most twice as often as on main. The answer (`#ERROR!`) and the recorded diagnostic
are main's, and nothing in it draws. The rule keeps it from growing further: one decider, so no successful decider is
read again before the failing one; no range call in it, so a chain of range calls does not compound it. Where IFERROR
catches the failure and the choice is read again, each read pays it once. Avoiding it would mean probing first for
every formula, or knowing ahead which built-in calls fail inside their handler.

`choiceAnswerTexts` is lifted out of `answersWrittenReference` (writtenReferenceChoice.ts) so both rules share the answer
places of each choice.

## Left out (reads as on main)

- A choice answering an error, and one not decided ahead, is still probed.
- IFS, SWITCH and nested choices decide by several deciders: a retry after a later one fails would repeat the earlier.
- A nested choice is still probed by the argument handing (`chosenReferenceBy`): leaving that probe out changed which
  error an engine failure in a decider gives (`=LEFT(NA(),IF(ABS(),IF(TRUE,1,2),22))`).
- Functions that look for the reference in their own handler: OFFSET, ROWS, COLUMNS, ROW, COLUMN, COUNTBLANK, TRIMRANGE.
- A choice with an array answer, an IF without its third argument, or a choice mixing a value with a reference.
- MATCH, VLOOKUP, HLOOKUP, LOOKUP and INDEX read the argument again in the handler, as their `+0` form does (#228).

## Verification

- `tests/engine/test_rangePlaceValueChoice.ts`: the issue's rows read once; criteria and lookup functions × generated
  choices of numbers read no more often than the `+0` form and answer alike; deciders handing draws on by name, engine
  failures and missing sheets behind an error pinned at main's answers and draw counts (that block passes on main).
- `tests/engine/test_writtenValueChoice.ts`: the rule both ways.
- Old beside new over generated formulas (range-place functions × generated choices of literals, references, arrays,
  calls, missing sheets, engine failures and drawing deciders, callbacks handed by name included): answers and recorded
  diagnostics identical, no formula calculating more often apart from the failing deciders above, and every formula holding a draw drawing exactly as often.
