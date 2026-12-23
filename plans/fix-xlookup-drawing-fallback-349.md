# fix: XLOOKUP's drawing if_not_found draws only when read (part of #349)

## Problem

In a formula naming no choosing call, `resolveReferenceCalls` resolves every OFFSET ahead, including one in XLOOKUP's
if_not_found, which XLOOKUP reads only when nothing matches. A draw in it was taken even when XLOOKUP found its value,
which shifted every later draw: `=XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))&"|"&RAND()` gave the second draw after
the bar, not the first.

## Decision (the "smallest PR" of the Codex design consult posted on #349)

Hold back only the narrow case and resolve it when XLOOKUP reads it:

- `drawingFallback.ts` names the case: a one-cell OFFSET (a one-cell base, no height or width) that draws (not
  `answersAlikeAhead`), written as the whole if_not_found of an XLOOKUP whose lookup value is no table and whose lookup
  and return arrays are written references, the XLOOKUP being the call's only enclosing call and standing beside no
  range operator.
- `resolveOffsetAndIndirect` leaves that call as written.
- XLOOKUP's not-found branch reads it through `referenceNamedBy` (one draw) and answers the cell it names, a blank cell
  as a blank element, as the reference resolved ahead is read on main (`&"x"` gives "x", `ISBLANK` TRUE).

Everything else keeps main's path: fallbacks under another function (`ABS(XLOOKUP(…))`), range-ending or multi-cell
fallbacks, INDIRECT and INDEX, FILTER's if_empty, ISOMITTED, and formulas naming a choosing call.

## Verification

- `tests/engine/test_drawingXlookupFallback.ts`: no draw on a hit, one on a miss; the blank, value and off-grid fallback
  answers and the five used-reference rows (3 / 33) as on main.
- Old-vs-new differential over generated XLOOKUP formulas (lookup values incl. tables and blanks, lookup and return
  shapes, OFFSET fallbacks of every kind, match modes, wrappers incl. `&`, unary minus, ISBLANK, ROWS, SUM, ABS, IF,
  range operator), with RAND and RANDBETWEEN replaced by fixed values in both trees: no answer differs.

## Left open (#349 stays open)

A drawing fallback under another function, a range-ending or multi-cell one, INDIRECT, INDEX, FILTER's if_empty and
ISOMITTED still draw ahead. The full fix needs a committed reading of the fallback that survives the evaluator's
re-evaluations (the consult's steps 3 and 4).
