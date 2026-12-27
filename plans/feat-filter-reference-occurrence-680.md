# Feat: hold a FILTER fallback's drawing OFFSET as one reference occurrence (#680, first step)

## Problem

A reference written in a formula is copied by every text rewrite, retry and array lift, and each copy is evaluated
afresh. An `OFFSET` moved by a draw in FILTER's if_empty therefore drew where FILTER kept rows and never read it, and
drew again for each reader that retried the call, so later draws in the formula came from other values.

## Design (Codex consult on #680, option A)

- `heldOccurrences.ts`: a scoped store of held references. A held reference is written in the formula text as
  `LET.VALUE(-n)`, so every rewrite copies the token, not the reference. It is resolved by the first committed
  reader, once; its reference text, or the error it raised, answers every later read. Released with the holding
  scope (`withHoldings`), so the number is never reused while the token can still be read.
- Ordinary scans never force a token: `callAnswersAnew` counts a token as answering anew, so nothing reads it ahead
  of its turn.
- `filterOccurrences.ts` (pure) finds the permitted fallbacks; `evaluateNamed` writes each as a held reference at the
  formula root; `filterHandler` reads a held fallback only when it keeps nothing.

## Permitted (and nothing else)

`FILTER(range,range<op>number,OFFSET(cell,rows,cols))`: range and cell unqualified and on the grid, the include the
same range compared with an unsigned number, rows and cols each a plain number or a draw of numbers
(`drawsOnlyNumbers`, alone or as `IF(TRUE,…)`), one at least a draw; and the cell's whole formula, as evaluated and as stored (equal but for a leading `=` and ASCII letter case,
`writtenAs`; holding no NUL; ASCII letters upper-cased), one of
`F`, `ROWS(F)`, `ABS(F+0)` or `POWER(F,F)`, with or without a trailing `&"|"&RAND()` (the consult's starting forms).
Other readers may read the held error otherwise, and a LET or LAMBDA around the FILTER may rebind its names (review
round 1), so any other formula reads as on main.

## Left out

Range ends, XLOOKUP fallbacks, lifted lookups, selectors, nested and LET/LAMBDA lifetimes, whole references and
spills: later steps of #680, in the order Codex set.

Every other enclosing formula, widened in later steps. A lifted operand read out of written order
(`ROWS(OFFSET(A1,RAND()*2,0))+OFFSET(A1,RAND()*2,0)` on main) is the lifted-operand step of #680.

## Tests

- `tests/engine/test_filterReferenceOccurrence.ts`: the consult's rows; formulas outside the forms (readers around the
  FILTER, LET rebinding, LAMBDA invocations) pinned as main answers them; the token's name guard; and a generated
  check of the forms against a LET-bound written-order oracle (`FILTER_OCCURRENCE_SEED`).
- `tests/engine/test_heldOccurrences.ts`: the store's lifecycle.
- `tests/engine/test_filterOccurrences.ts`: permitted and refused forms.
