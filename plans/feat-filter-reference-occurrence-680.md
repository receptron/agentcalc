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
(`drawsOnlyNumbers`, alone or as `IF(TRUE,…)`), one at least a draw; not inside `LAMBDA(` or `LAMBDA.APPLY(`, whose
every invocation reads its own fallback.

## Left out

Range ends, XLOOKUP fallbacks, lifted lookups, selectors, nested and LET/LAMBDA lifetimes, whole references and
spills: later steps of #680, in the order Codex set.

A FILTER written bare as an operator's operand beside one inside a scalar call
(`ROWS(FILTER(…))&"|"&FILTER(…)`) is lifted and read before it, out of written order, as a plain `OFFSET` written
there is on main (`ROWS(OFFSET(A1,RAND()*2,0))+OFFSET(A1,RAND()*2,0)`): the lifted-operand step of #680.

An operator stops at an error operand before reading the later ones (`NA()-RAND()` draws nothing), so a held
fallback after an error is never read and draws nothing, where main resolved it ahead.

## Tests

- `tests/engine/test_filterReferenceOccurrence.ts`: the consult's rows, error fallbacks under COUNTBLANK and XLOOKUP,
  MAP over a LAMBDA, the token's name guard, and a generated check against a LET-bound written-order oracle
  (`FILTER_OCCURRENCE_SEED`).
- `tests/engine/test_heldOccurrences.ts`: the store's lifecycle.
- `tests/engine/test_filterOccurrences.ts`: permitted and refused forms.
