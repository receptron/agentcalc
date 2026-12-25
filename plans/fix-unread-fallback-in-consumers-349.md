# Unread XLOOKUP fallbacks draw nothing inside calls and chosen parts (part of #349)

## Problem

#468 stopped a drawing fallback from drawing when the XLOOKUP surely finds its value, but only for an XLOOKUP standing
in no call of the cell's own formula. Inside a call or a chosen branch the fallback was still resolved ahead, its draw
taken and every later draw shifted: `=ABS(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))&"|"&RAND()` gave the second draw
after the bar, as did `IF(TRUE,…)`, `SUM`, `ISREF`, `ROW` and a LAMBDA's body.

## Rule

The rewrite of #468 (an unread fallback written as its OFFSET's base, the find decided from the sheet as written) is
applied wherever the engine resolves reference calls ahead (`resolveReferenceCalls`), not only to the cell's formula:

- every XLOOKUP in the text is taken, whatever call holds it, except one inside an array constant; its name is read as
  for a lookup standing alone: it meets its bracket (`XLOOKUP (…)` keeps main's reading), and it runs back to an
  operator, a separator, a bracket, an ASCII space or a tab, so any other character before it, non-ASCII whitespace included,
  makes it another name (`ABS(\u00a0XLOOKUP(…))` keeps main's reading);
- a text spelling a choosing call's or LET's name is left as written, as before; each part of it evaluated on its own
  (a chosen branch, a LAMBDA's body) is a text of its own and is read by the same rule;
- every other condition of #468 is unchanged: the lookup value, the lookup and return ranges, the fallback's form and
  length, the bracket depth, line breaks, square brackets, a range operator beside the call.

A lookup that may miss is not touched, so a fallback that is read resolves and draws as on main.

The scan of written cells is bounded per sheet calculation (#468's budget). A lookup standing alone in a cell's formula
keeps #468's reading and budget; lookups reached inside calls and chosen parts have a budget of their own, so they can
never leave a lookup standing alone undecided where main decided it.

## Implementation

- `src/engine/drawingFallback.ts`: the scan takes a reach, `"standing alone"` (#468's, unchanged) or `"anywhere"`
  (every XLOOKUP outside an array constant).
- `src/engine/evaluatorContext.ts`, `src/engine/sheetEvaluation.ts`: the cell's formula is rewritten before evaluation
  as in #468, with its own written-lookup reading; a second reading is offered on the evaluation context as
  `unreadFallbacksAsBase`, reaching anywhere.
- `src/engine/referenceCalls.ts`: `resolveReferenceCalls` rewrites the text it is given before reading ahead.

## Left for later (#349, #680)

- A text holding a value LET or a LAMBDA call bound (`LET.VALUE(n)`), such as a body `MAP` calls, spells LET and keeps
  main's reading ahead.
- FILTER's if_empty, INDIRECT and INDEX fallbacks, RANDBETWEEN, multi-cell and range-ending OFFSETs, calculated lookup
  values: as on main. The dynamic fix needs a retained reference resolution (#680).

## Tests

- `tests/engine/test_unreadFallbackInConsumers.ts`: draws and answers inside calls, chosen branches and a LAMBDA, and
  misses, a range operator and a `MAP` body as on main.
- `tests/engine/test_drawingXlookupFallback.ts`: the shapes inside a call move from main's draws to none.
