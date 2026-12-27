# Feat: hold a FILTER fallback that is a whole OFFSET or INDIRECT, or a range with drawing ends (#680, second step)

## Problem

The first step held only `OFFSET(cell,rows,cols)` in FILTER's if_empty. A fallback written as a range whose end draws
(`A1:OFFSET(A1,RANDBETWEEN(2,2),0)`, `A1:INDIRECT("A"&…)`, `A1:INDEX(A1:A12,…)`), or as a whole OFFSET of a range or a
whole drawing INDIRECT, still drew where FILTER kept rows and never read it. An end whose displacement is a drawn
`IF(TRUE,…)` answered #VALUE! where FILTER read it.

## Design (the #680 consult's step 2)

- `heldReferenceText.ts` (pure) says which fallback texts may be held:
  - a whole drawing call: `OFFSET(cell or range, rows, cols)` or `INDIRECT("text"&draw)`;
  - a range `end:end`, each end a cell or a drawing call naming one cell (`OFFSET(cell,…)`, `INDIRECT("text"&draw)`,
    `INDEX(range,draw[,cols])`), at least one end a call.

  Everything is unqualified and on the grid. Positions are each a plain number or a draw of numbers, at least one a draw.

- `heldReferenceResolution.ts` resolves a held fallback once, when FILTER reads it:
  - a whole call through `resolvedCall`;
  - a range by resolving its ends in written order and joining them. An INDEX end goes through `indexCallReference`, picking an area. The first end's error answers for the whole range, and a later end is not drawn.
- `filterOccurrences.ts` uses that grammar. A range fallback is held only where the whole formula is `@`, `ROWS(@)` or `ABS(@+0)`, with no trailing draw and no `POWER`. Where the range is written in the formula, main reads its error ahead, and that stops the later draw or operand.

## Left out

- Ranges and calls naming a sheet.
- Range fallbacks beside a trailing draw or inside POWER.
- Lookups, selectors, nesting, lifetimes, whole references and spills: later steps of #680.

## Tests

- `tests/engine/test_filterRangeOccurrence.ts`: unread and read endpoint variants, the IF-wrapped end, written-order ends, an erroring first end, and the forms left as on main.
- `tests/engine/test_heldReferenceText.ts`: permitted and refused writings, and `referenceEnds`.
- `tests/engine/test_filterReferenceOccurrence.ts`: the generated check now also draws range fallbacks for the single-FILTER forms.
