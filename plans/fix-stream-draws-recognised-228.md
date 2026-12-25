# fix: count SAMPLE, RANDOM.DRAW and LHS as draws (part of #228)

## Problem

`answersAlike.ts` lists the calls that answer anew (`RAND`, `RANDBETWEEN`, `RANDARRAY`, `NOW`, `TODAY`). Every rule
that keeps an argument's reading, or refuses to read one ahead, asks that list. `SAMPLE`, `RANDOM.DRAW` and `LHS`
draw from the same stream when their seed is left out (`seed-arg.ts`, `nextStream`), but are not on it, so an argument
calling one is read ahead, the reading is then refused (`readKeeping` sees the draw), and the call reads it again.
Measured beside the argument bound by `LET`: `=XLOOKUP(1,A1:A3,SAMPLE(A1:A10,3))` answered from the fifth draw (LET:
the first), `ROWS(LHS(1,3))` took two draws, `SUM(TRIMRANGE(SAMPLE(A1:A10,3)))` seven.

## Change

A sampler call counts as a draw only where its seed slot (zero-based: `SAMPLE` 2, `RANDOM.DRAW` 3, `LHS` 2) is absent
or empty, as `seedArg` and `isLeftOut` read it; any text written there, a cell or a calculation included, is a seed, so the
sampler takes no seed draw of its own (a draw written in the slot still draws). `streamSeedSlot.ts` decides it from the call's written arguments, and `answersAlike.callAnswersAnew`
asks it beside `answersAnew` wherever the call's text is in hand: `evaluatesAlike`, `computedRangeReads`
(`keepsValue`, `callsOnlyPureFunctions`, the drawn-argument check), `rangeErrorReads.alikeBesideDraws` and
`aggregateDrawnValues`. `answersAnew` by name alone keeps main's list, so a seeded call answers as on main everywhere,
and a sampler only named (handed to a helper, or a token in `drawnOperands`) keeps main's reading. A sampler name
with its `(` not right after it is never called (`#NAME?`), and a name a `LET` or `LAMBDA` call binds is not counted
where that call surrounds it in the text a reader classifies (`bindingScopes` spans the whole call, computed once per
text). So a sampler called in its own binding's value is counted where a reader sees it without the `LET` around it,
as the `LET`-bound form reads it, and left at main's reading where the reader sees the whole `LET`. Only a call the evaluator dispatches
counts: a whole name (not after a digit, dot or name character), its `(` right after it, outside an array constant,
with an argument count it accepts, and in no argument an enclosing call leaves unread: a call refused for its count
reads none, one refused at an empty ToolPak place reads those before it (the built-in registry's bounds read as
`passesCountCheck` reads them, a trailing empty argument it drops included; workbook functions are not consulted, so
the per-text cache cannot go stale). One scan per text finds bracket closes, array-constant depth,
bound-name and refused-call coverage, and each check walks only its call's top-level characters.

## Left in #228

From the Codex consult posted on #228: a one-value draw at a range place (`COUNTIF(RAND()/0,1)`), a draw written
twice or beside a callback, Database criteria, compound operands, and MATCH's match type. An unseeded sampler now
takes the paths `RANDARRAY` takes on main, so where those differ from the `LET` form (a drawing key losing an
`XLOOKUP`'s reference, an earlier range error passed over, a whole argument read twice under `IFERROR`) it differs
alike; those are #228's rows for every draw, not this change's. A call the evaluator lifts over its array operands before
refusing its count or an empty place (`INDEX(EDATE(,LHS(1,3)),1)`, `INDEX(ABS(LHS(1,3),2),1)`) leaves its sampler
uncounted, so it reads as on main, drawing as main draws.

## Verification

- `tests/engine/test_streamDrawsRecognised.ts`: ten readers × four stream draws against the `LET` form (answer and the
  next draw); the full `TRIMRANGE` spill; seeded controls for each sampler; main's answers for seeded calls read
  ahead; an empty seed slot counted as left out. Red on main's source.
- `tests/engine/test_streamSeedSlot.ts`: the seed-slot rule, empty, malformed and unclosed calls included.
- `tests/engine/test_computedRangeReadOnce.ts`: the pin of main's double reading of `SAMPLE` now compares with its
  `LET` form; `tests/engine/test_trimRangeReadOnce.ts`: its two `SAMPLE` pins of main's double reading move to the new
  suite as `LET` comparisons.
