# fix: an OFFSET or INDIRECT a choosing call answers beside `:` is its reference (#277)

The rest of #277 after #308: a choosing call beside the range operator whose chosen argument is an OFFSET or INDIRECT
call (`=SUM(B2:CHOOSE(1,OFFSET(A11,0,0),B1))`, `=SUM(B2:IF(TRUE,INDIRECT("A11"),B1))`).

## Cause

`chosenCell` (choiceRanges.ts) takes the argument a choosing call answers and keeps it only when it is a plain
reference, an INDEX call resolved, or an error. An OFFSET or INDIRECT call was neither, so the rewrite declined and the
range was read from values: a blank cell became the time `12:00` beside B2, any other cell #VALUE!.

## Change

- referenceCalls.ts: `referenceCallAnswer(text, context)` reads a whole OFFSET or INDIRECT call to the reference it
  names, or its error code, through the same `resolvedCall` the resolver ahead of evaluation uses; null for any other
  text.
- choiceRanges.ts: `chosenCell` resolves the chosen argument through it after INDEX, so the range ends at the reference.

## Verification

- Main against the fix over generated formulas (outer functions around `B2:<chooser>(<argument>)`, both sides of `:`,
  choosers IF, CHOOSE, IFS, SWITCH, IFERROR, LET and nested IF, arguments OFFSET and INDIRECT on blank, filled,
  off-grid and other-sheet cells, plain references and values): every changed answer has an OFFSET or INDIRECT chosen,
  and is the answer of the reference written in its place.
- Tests: the issue's forms and their siblings, errors and other-sheet references, draws taken once, and
  `referenceCallAnswer` both ways.

## Left as it is

- IFERROR, IFNA and LET around an OFFSET or INDIRECT keep #308's permitted forms (plain references only).
