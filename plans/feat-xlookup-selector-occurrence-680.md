# Feat: decide a drawing XLOOKUP lookup value and modes before its held fallback (#680, fifth step)

## Problem

A held XLOOKUP fallback (#862, #865) was held only where the lookup value and modes draw nothing. Where they draw, the
fallback was drawn ahead of them, so they took later draws: `XLOOKUP(1+(RAND()>0.5)*98,…,OFFSET(A3,RAND(),0))&"|"&RAND()`
was "21|0.6" / 3, and `XLOOKUP(99,…,OFFSET(A1,RAND()*2,0),RAND()*0)` 1. The selector was drawn again where the formula
was evaluated again (`ABS(…+0)`), and a picked fallback was read as a value (`ROW` #VALUE!, `ISREF` FALSE).

## Design (the #680 consult's step 5)

- `filterOccurrences.ts`: a lookup value or mode may be a selector that draws (`drawnSelector`), written as numbers,
  quoted text, cells, TRUE/FALSE, `RAND()` and `RANDBETWEEN(int,int)` joined by operators, at most one bracket deep.
  `heldOccurrences` answers `HeldSpan`s in written order: the fallback as a `reference`, each drawing selector as a
  `value`.
- `evaluator.ts` `withOccurrencesHeld`: a value span is calculated when the formula is rewritten, in written order, and
  written as its literal (`writtenValue`), so the lookup reads it as a written key and nothing calculates it again; the
  fallback stays a reference resolved when a miss reads it. Selectors therefore draw before the fallback whatever the
  argument order, the order #693 settled.
- A draw's name inside quoted text is no draw. A cell's formula is held only where it is evaluated as written
  (`writtenAs`, as in the earlier steps): one the calculator rewrites as it reads it (redundant brackets, long numbers,
  spaces at a range's colon, line breaks, escaped text) reads as on main.
- Selectors are drawn ahead of the whole formula, so a lookup holding one is held only as its formula's one call
  (`SOLE_XLOOKUP_FORMS`, shared with lifted keys: the forms without `POWER(@,@)`).

## Left out

- `POWER` with a drawing selector, selectors past the grammar (functions other than the draws, nested brackets,
  escaped quotes, ranges), a reader around the lookup that is not a held form: read as on main.
- Nesting, LET/LAMBDA lifetimes, sheets, whole references and spills: later steps of #680.

## Tests

- `tests/engine/test_xlookupSelectorOccurrence.ts`: the consult's red rows, a drawn mode on a hit and a failing one,
  references, a retry, lifted keys with a drawn mode, rows left as on main, and a generated comparison against a formula
  that draws the selectors first, then the fallback a miss reads. Rerun a seed with `XLOOKUP_SELECTOR_SEED=<seed>`.
- `tests/engine/test_filterOccurrences.ts`: drawing selectors found as values; refusals.
- `tests/engine/test_xlookupLiftedOccurrence.ts`: a lifted range-end error's draw pinned (#865 review).
- `tests/engine/test_drawingXlookupFallback.ts`, `tests/engine/test_xlookupReferenceOccurrence.ts`: the rows above.
