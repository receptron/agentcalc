# fix: MATCH answers the error a drawn match type lands on (part of #228)

## Finding

`matchCallOverArray` calculates a match type that is not written as -1, 0 or 1 once and writes the call with the
value it read, so a drawing match type is drawn once per call. A number, a text or a logical value is written; an
error was not, so the call was left as written and each lookup value calculated the match type again: the first
draw's error was lost and the answer came from later draws.

## Fix (design from the Codex triage consult on #228)

`writtenMatchType` writes an error as its literal (`#N/A`), for MATCH to answer as it answers any error match type,
where the match type answers only values (`answersOnlyValues` in `valueAnswer.ts`, a permitted-forms rule: a text with
no reference, a value-answering grammar, a choice whose every answer is one of these, or SINGLE or `@` around one), so the error was calculated.
Any other match type is left to the call: one answering an error cell through a reference (`A1`, `(A1)`, `IF(TRUE,A1)`,
`INDEX(…)`, `A2#`) is #REF! there, as MATCH answers with one lookup value. The existing checks stay: a match type naming a missing sheet or drawing a chart is still left to
the call.

## Checked

- Generated `MATCH(lookup, array, type)` over lookups (one value, arrays), arrays and drawn match types landing on
  errors (written, calculated, from missing sheets, arrays) or values, with scripted draws, old against new: every
  changed answer and draw count equals the same match type bound by `LET`.
- The round's tests fail on the old code.

## Left open

A `LET`-bound match type over an array of lookup values (`=LET(m,2,MATCH({25;30},{10;20;30},m))`) answers #N/A where
the written `2` answers by its sign; #830.
