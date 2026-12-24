# Fix: a missing-sheet operand one level down still answers the first error in turn (#492)

## Problem

Since #434 a reference to a missing sheet standing alone as an operand of the cell's formula is `#REF!` on either
side of an operator. One level down the first error in turn still won: `=ROUND(NA()+Missing!B1,0)`,
`=LET(x,NA(),x+Missing!B1)`, `=LAMBDA(x,NA()+Missing!B1)(1)`, `=NA()+(Missing!B1*2)` and
`=INDEX(NA()+Missing!B1:B2,1)` were `#N/A`.

## Decision

They are `#REF!`: the rule is about an operator expression, and a call's argument, a LET or LAMBDA body and a
bracketed part are operator expressions as much as the whole formula is. The expression's value is `#REF!`, so a
function reading it sees `#REF!` (`ISNA` is FALSE, `IFNA` passes it on, `IFERROR` catches it).

#490 showed that re-deriving this from the text the evaluator rewrites leaks (INDIRECT results, inlined LAMBDA
bodies, defined names). So the decision is taken once, on the cell's formula as written, and carried through the
rewrites by writing it into the text before them: each such argument or bracketed part `E` becomes
`SHEET.MISSING(E)`, an engine-internal call answering `E` with each error read as `#REF!`. Every element of `E` is an
error (its missing operand is), so nothing else changes; the other operands are still calculated, so reads, loops and
volatile calls are unchanged.

- The call is the engine's, not `IFERROR`: a formula may bind `IFERROR` in LET or LAMBDA, and a typed
  `SHEET.MISSING` is `#NAME?` like the other engine names. It is written after typed engine names are refused and
  before names are written.
- It answers a table only when `E` is over one, so a single value is read in turn as `E`'s own would be.
- A group standing for its reference inside an expression that is itself rewritten, or the formula's own, is left to
  that expression: one call per chain of groups, and a circular read beside the group is reported as without it.

## What counts (stated by what is permitted)

- The formula's brackets are read as a tree; a `(` after a name or a `)` opens a call, any other a group; nothing in
  an array constant is weighed; a formula whose brackets do not pair is not weighed at all, nor one holding a `[`.
- An expression is the whole formula, a call's argument, or a group without a top-level comma (a union is not).
- An operand counts as #434 counts it (a lone reference on a missing sheet, after a value or at the start, signs passed
  over), or is a group, alone in its operand, whose expression has such an operand.
- An argument or group expression with at least one operator and a counting operand is rewritten; the whole formula
  keeps #434's answer-level check, which now also counts a group.

## Change

- `src/engine/missingSheetOperands.ts`: one iterative bracket-tree reading behind `missingSheetOperand` and the new
  `withMissingSheetOperandsAhead` (both pure).
- `src/engine/calculator.ts`: the cell's written formula goes through `withMissingSheetOperandsAhead` before names and
  tables are written.
- `docs/functions.md`, `docs/ChangeLog.md`.

## Tests

`tests/engine/test_missingSheetOperands.ts`: the pure rewrite both ways (rewritten forms; lone references, the
formula's own operands, unions, array constants, a reference a call hands on, malformed text, structured references
kept); the issue's rows and the readers around them in the engine; a seeded generator over calls around an operator
chain, checking the answer does not depend on where the reference stands and equals the call of a written `#REF!`.
