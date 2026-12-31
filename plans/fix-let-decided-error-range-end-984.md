# fix: a LET deciding a well-written call beside `:` answers its decided cell holding an error (#984)

## Finding

With A1:A5 = 1..5 and B3 `=1/0`, `=ROWS(LET(x,IF(TRUE,B3,A1),x):A5)` and `=ROWS(LET(x,IFNA(B3,A1),x):A5)` answered
#DIV/0! where `=ROWS(B3:A5)` answers 3. A LET deciding a call (`letReference`, writtenLetEnd.ts) is kept only where the
LET's answer agrees with its decided cell's, and `answersAgree` reads every error as disagreeing. #981 left equal errors
out there: the decision reads `IF (`, an inner `LET (` or an IF / IFS / SWITCH given a count it does not take as a call,
where the evaluator answers an error of the call's own writing, which may equal the cell's.

## Fix

A fail-closed permit, decided once from the cell's formula as written (errorPassingPermit.ts `isPermittedDecidedLet`),
stated as what is permitted. Where #981's cell-level permit (`passesErrorsAround`) already holds, a LET deciding a call
may let equal errors agree only when that LET, as the cell's formula writes it, is written against its bracket with an
odd count LET takes as registered, binds names each to a permitted term of the names bound before it, and calculates
one. A permitted term is a cell, TRUE or FALSE, a whole number, an earlier bound name, or an IF, IFS, CHOOSE, SWITCH,
IFNA or IFERROR written against its bracket, given a count it takes (IFS in pairs), whose every argument is a permitted
term. No group, operator, comparison, empty slot, nested LET or other call: each was a way for the evaluator's LET to
read otherwise than its in-place reading (review rounds 1 and 2), so the rule lists what is read alike rather than
patching what is not. Some safe LETs are refused with it, deliberately: a name spelled like a cell, even one past
the grid (`XFE1`), or a LET deeper than `MAX_BRACKET_DEPTH`. Everything outside the permit reads as on main: strict
agreement.

The permit reads the LET as the user wrote it: it holds only where the formula the resolver reads is the cell's own
formula with its references upper-cased and nothing else rewritten (`@B3`, `SINGLE(B3)`, an intersection, a name written
in or a line break read as a space each keep strict agreement).

The permit reaches the reader as `passesDecidedErrors` beside `passesErrors`; `letPassed` uses it for a decided LET and
keeps `passesErrors` for a plain-reference LET.

Left out: the decided cell is still read to compare it with the LET, on main as here, so a cell depending on the formula
loops and a drawing cell is read out of turn. That read-to-decide is #982's (shapes noted there).

## Verification

- `tests/engine/test_errorHoldingRangeEnd.ts`: the issue's formulas and the other choosing calls answer as the reference
  written; the shapes from #981's review and this one's (spaced, miscounted, even or overlong LET, grouped or empty bindings) read as on main; the generated check now writes decided LETs too.
- Old against new over generated formulas (decisions, spaced and miscounted calls, spaced LETs, readers in and outside
  the permit, either side of `:`): every changed answer equals the reference written out, and no spaced form changed.
