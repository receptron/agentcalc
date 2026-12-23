# fix: XLOOKUP's unread drawing if_not_found draws nothing (part of #349)

## Problem

In a formula naming no choosing call, `resolveReferenceCalls` resolves every OFFSET ahead, including one in XLOOKUP's
if_not_found, which XLOOKUP reads only when nothing matches. A draw in it was taken even when XLOOKUP found its value,
which shifted every later draw: `=XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))&"|"&RAND()` gave the second draw after
the bar, not the first.

## Decision (Codex design consult on PR #468 after review round 1; narrowed after rounds 2 to 10)

Decide once, on a cell's whole formula as the engine reads it (after names, intersections and numbers past the digits
it keeps are written out), before anything is read ahead, from the sheet as written, reading nothing calculated:

- `drawingFallback.ts` (pure, `withUnreadFallbacksAsBase`), one pass over the formula: in a cell formula on one line (no CR, LF, U+2028 or U+2029: the evaluator
  dispatches some calls by patterns that stop at a line break) that spells no
  choosing call's or LET's name (called or handed on as a value) calls no bracketed value (`)(`) and holds no square bracket (structured or external references), with every bracket closed by one of its kind and none nested past Excel's limit of 64 (deeper ones may exhaust the evaluator's stack), an XLOOKUP standing
  in no call and in no array constant, and beside no range operator. An opening bracket groups only at the start or where
  the last character before it, spaces aside, is an operator, a separator or another opening bracket; any other (after a
  name, a reference or a closing bracket) counts as a call. The fallback is at most 128 characters, since a longer one
  may hold operator chains whose evaluation exhausts the stack on main.
  A call's name is every character up to an operator, separator, bracket or space, so `税(…)` is a call and `税XLOOKUP`
  no XLOOKUP. The XLOOKUP has exactly four arguments, a written return reference, and as if_not_found an OFFSET of one unqualified
  cell with no height or width whose displacements are numbers, `+ - * / ^`, brackets and `RAND()` alone, at least one.
- `writtenLookup.ts` (pure): the lookup value is an unsigned number literal of at most 15 digits, or one unqualified cell holding a
  stored number, neither subnormal (the engine's arithmetic need not keep one); the lookup range is unqualified, one row or column (the only shape XLOOKUP searches) inside the written rows, every cell a stored value (no formula, no
  blank a spill could fill), and one of them that number exactly. Only then is the find sure where XLOOKUP's own exact
  search runs (a lookup range of the wrong shape is `#VALUE!` before any search, and the fallback is unread there too).
  Nothing is read through the engine, so no formula is calculated and no spill is probed ahead. A scan stops at the
  first cell that is not a stored value. Each range is scanned at most once per sheet calculation and its numbers kept, keyed by its area whatever its spelling,
  so many lookups of one shared range scan it once. The cells one sheet calculation scans are bounded by a budget
  (`MAX_SCANNED_CELLS`); a range larger than what is left is not decided here, so its lookup keeps main's draw. Time and
  memory are therefore bounded by the budget, whatever the formulas.
- The scan for calls is one pass: a count of the named calls and array constants open, and OFFSET and RAND looked for
  apart.
- `sheetEvaluation.ts`: one written-lookup reading per sheet calculation; only the fallback's own text is replaced, everything around it kept as written; `evaluateAnswer` writes the fallback as the OFFSET's base, which XLOOKUP never reads.
- Nested evaluations (an IF branch, a LAMBDA body, an element over arrays) never take this path and keep main's reading.

## Verification

- `tests/engine/test_drawingXlookupFallback.ts`: draw counts on hits and misses, including every shape review rounds
  1 to 10 named as kept on main's path (brackets nested past the limit, fallbacks past 128 characters, signed literals and subnormal lookup values, square brackets, mismatched brackets, line breaks incl. U+2028 and U+2029, array constants, calls through bracketed values, choosing names handed on,
  a lookup row missing a cell), and as hits after the engine's normalization (an intersection, a literal past the kept
  digits); blank, value, off-grid, circular, used-reference, arity-error and spill answers as on main (the spill check compares the whole sheet and its errors in order); both draws of `RAND()+RAND()` saved; the pure rewrite and
  `writtenLookup` in both directions, and a formula of thousands of calls.
- Old-vs-new differential over generated XLOOKUP formulas (lookup values incl. tables, blanks, literals and computed
  values; lookup and return shapes; OFFSET fallbacks of every kind incl. nested, computed-base, self-referring and
  malformed ones; match modes; wrappers incl. `&`, IF, LET, unary minus, grouping, ISBLANK, ROWS, SUM, ABS, range
  operator, nested XLOOKUP). With RAND and RANDBETWEEN fixed in both trees no answer differs; with real draws every
  difference is a hit with the same found value and fewer draws before the later one.

## Left open (#349 stays open)

A drawing fallback under another function or a choosing call, a computed or text lookup value, a lookup range holding
formulas or blanks or on another sheet, match modes, RANDBETWEEN, a range-ending or multi-cell fallback, INDIRECT,
INDEX, FILTER's if_empty and ISOMITTED still draw ahead.
