# fix: XLOOKUP's unread drawing if_not_found draws nothing (part of #349)

## Problem

In a formula naming no choosing call, `resolveReferenceCalls` resolves every OFFSET ahead, including one in XLOOKUP's
if_not_found, which XLOOKUP reads only when nothing matches. A draw in it was taken even when XLOOKUP found its value,
which shifted every later draw: `=XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))&"|"&RAND()` gave the second draw after
the bar, not the first.

## Decision (Codex design consult on PR #468, after review round 1)

Decide once, on a cell's whole formula, before anything is read ahead, and only where the decision needs no draw:

- `drawingFallback.ts` (pure, `withUnreadFallbacksAsBase`): in a cell formula naming no choosing call or LET, an
  XLOOKUP standing in no call (grouping brackets aside) and beside no range operator, with exactly four arguments, a
  lookup value that is a literal or one written cell (not a range of one cell, such as a bounded `B:B`), written lookup
  and return references, and as if_not_found an OFFSET of one written cell with no height or width whose displacements
  are numbers, `+ - * / ^`, RAND and RANDBETWEEN alone (no percent, at least one draw).
- Every cell the search reads (the lookup value's cell, the lookup and return ranges) must hold a value written in the
  sheet (`writtenValues.ts`: no formula, no blank a spill could fill), so searching ahead calculates nothing and cannot
  meet the formula's own cell; this keeps an answer a range decides before the lookup (`=NA():A1+XLOOKUP(…)`) as main.
- `sheetEvaluation.ts`: `evaluateAnswer` asks XLOOKUP's own search (`xlookupFinds`) whether it finds its value; where
  it does, the fallback is written as the OFFSET's base, which XLOOKUP never reads. Otherwise the formula is unchanged.
- Nested evaluations (an IF branch, a LAMBDA body, an element over arrays) never take this path, so they keep main's
  reading: no special answer path, no change to how a blank cell reads.

## Verification

- `tests/engine/test_drawingXlookupFallback.ts`: draw counts on hits and misses, including every shape review rounds
  1 and 2 named as kept on main's path; blank, value, off-grid, circular and used-reference answers as on main; the pure
  rewrite in both directions.
- Old-vs-new differential over generated XLOOKUP formulas (lookup values incl. tables, blanks, literals and computed
  values; lookup and return shapes; OFFSET fallbacks of every kind incl. nested, computed-base and self-referring ones;
  match modes; wrappers incl. `&`, IF, LET, unary minus, ISBLANK, ROWS, SUM, ABS, range operator, nested XLOOKUP).
  With RAND and RANDBETWEEN fixed in both trees no answer differs; with real draws every difference is a hit followed by
  a later draw, one draw fewer.

## Left open (#349 stays open)

A drawing fallback under another function or a choosing call, a computed lookup value, match modes, a range-ending or
multi-cell fallback, INDIRECT, INDEX, FILTER's if_empty and ISOMITTED still draw ahead.
