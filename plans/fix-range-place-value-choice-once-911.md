# fix: a choice at a range place answering only written values is calculated once (part of #911)

## Finding

`=XMATCH(1,IF(LEN(SPARKLINE({1,2}))=0,1,2))` calculated the choice twice where `=XMATCH(1,IF(…)+0)` calculates it once.
The call's range-error reading (`computedRangeError`, rangeArguments.ts) first asked `referenceOf` for the reference the
choice names, which decides it, then read it for its value, which decides it again. A nested choice
(`IF(c,IF(d,1,"b"),-2.5)`) was decided once more by the argument handing (`chosenReferenceBy`, answeredReferences.ts),
which asks the same question.

## Rule (stated as what is permitted)

`answersWrittenValue` (writtenValueChoice.ts, pure): a number, logical, string or error literal, or an IF, CHOOSE, IFS or
SWITCH whose every answer is one, nested choices included, brackets aside. Its deciders may be anything, as their value
is never the answer and their error is no reference. Anything else (a reference, a calculation, an array, an IF without
its third argument, an empty answer, IFERROR, LET, a spaced call) reads as on main.

Such a text can name no reference, so `referenceOf` can answer only null or an error code:

- `computedRangeError` ignores an error code it names except, for an argument decided ahead, to compare it with the
  value's error, which deciding the same choice alike gives; so it is not asked.
- `chosenReferenceBy` keeps only a sole reference; so it is not asked.

`choiceAnswerTexts` is lifted out of `answersWrittenReference` (writtenReferenceChoice.ts) so both rules share the answer
places of each choice.

## Left out (reads as on main)

- Functions that look for the reference in their own handler: OFFSET, ROWS, COLUMNS, ROW, COLUMN, COUNTBLANK, TRIMRANGE
  still decide such a choice once more than its `+0` form.
- A choice with an array answer, an IF without its third argument, or a choice mixing a value with a reference.
- MATCH, VLOOKUP, HLOOKUP, LOOKUP and INDEX read the argument again in the handler, as their `+0` form does (#228).

## Verification

- `tests/engine/test_rangePlaceValueChoice.ts`: the issue's rows read once; criteria and lookup functions × generated
  choices of each kind read no more often than the `+0` form and answer alike. Removing either guard turns it red.
- `tests/engine/test_writtenValueChoice.ts`: the rule both ways.
- Old beside new over generated formulas (range-place functions × generated choices of literals, references, arrays and
  calls): answers identical, no formula calculating more often.
