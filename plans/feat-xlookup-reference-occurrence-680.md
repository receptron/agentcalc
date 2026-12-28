# Feat: hold an XLOOKUP fallback unread and pick it as a reference (#680, third step)

## Problem

An XLOOKUP whose if_not_found is a drawing reference drew it ahead, where the lookup found its value and never read it:
`XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0):A3)&"|"&RAND()` was "1|0.8" with two draws, where written order gives
"1|0.3" with one. Where it was read, a fallback moved by `IF(TRUE,RAND())` came back as a value, so `ISREF` was FALSE,
`ROW` #VALUE! and a blank cell 0; and two fallbacks written alike under `POWER` drew right to left.

## Design (the #680 consult's step 3)

- `filterOccurrences.ts` finds held arguments for two calls, each described by a `HeldCall` (its argument check and its
  permitted whole-formula forms):
  - FILTER, as before;
  - `XLOOKUP(key, range, range, fallback[, mode[, mode]])`: the key numbers, quoted text or cells joined by arithmetic,
    so the search draws nothing; the lookup and return ranges on the grid of the formula's own sheet; the modes whole
    numbers; the fallback a reference `isHeldReference` permits.

  The XLOOKUP forms are `@`, `@&"x"`, `ISREF(@)`, `ISBLANK(@)`, `ROWS(@)`, `SUM(@)`, `ABS(@+0)`, `POWER(@,@)`, each
  with or without a trailing `&"|"&RAND()`, and `ROW(@)` without one (ROW reads a fallback's error ahead, which stops
  the trailing draw).

- `xlookup.ts` `pickedArgument`: on a miss, a held fallback is picked as the reference (or error) it resolves to, once.
  The handler's own read of the token goes through `LET.VALUE(-n)`, which reads the same resolution.
- `chosenArgument.ts` `alikePickingCall`: the decision-holding veto (a formula naming INDIRECT) no longer refuses a
  pick whose fallback is held, as the held fallback is resolved only when the pick reads it.
- `answeredReferences.ts` `referencedOperands`: a formula holding an occurrence probes its operands left to right, so
  the probe that resolves each held fallback takes its draws in written order.

## Left out

- Keys or modes that draw (the selector-first step), arrays of keys (lifting), nesting, LAMBDA and LET lifetimes,
  sheets, whole references and spills: later steps of #680.
- `ROW(@)` beside a trailing draw, `IF(TRUE,@)` and other readers around the XLOOKUP read as before.

## Tests

- `tests/engine/test_xlookupReferenceOccurrence.ts`: the consult's red rows, references read through ISREF, ROW,
  ISBLANK, SUM and ROWS, retries, siblings, formulas left as on main, and a generated comparison against a formula that
  draws the fallbacks a miss reads first and writes their values in. Rerun a seed with `XLOOKUP_OCCURRENCE_SEED=<seed>`.
- `tests/engine/test_filterOccurrences.ts`: XLOOKUP calls and forms permitted and refused.
- `tests/engine/test_drawingXlookupFallback.ts`: rows that pinned main's extra draw on a hit now take none.
