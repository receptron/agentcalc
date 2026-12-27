# Fix: a drawing range argument after an earlier scalar draw (#605, part)

## Problem

A drawing range argument is settled once where the call reads it first (`rangeSettlement.ts`), only when every
argument read before it draws nothing. When an earlier criterion or lookup value draws, the range is left to the
call, which reads it again, and its error is lost: `=COUNTIFS(S!A1,RAND(),IF(TRUE,1/0,RAND()),1)` was `#VALUE!` where
the same arguments bound by `LET` give `#DIV/0!`.

## Fix

`earlierScalarDraws.ts` (pure) PERMITS the earlier draws a range may wait on: in COUNTIFS or SUMIFS, every
argument before the range is either a whole `RAND()` at a value place or one the settled path already lets be read
after it (`settlesAfter`). Where it permits, `settlingRangeError` draws those `RAND()`s in written order, writes each
into `args` as the number it drew, and settles the range as before. Everything else keeps main's reading.

The draws are written into `args`, so a range left unsettled after them, and the call itself, read the numbers rather
than drawing again. A range settled as a value is then written as a one-cell array (`{0.68}`), as the same value bound by
`LET` reads at a range place; a written value would be `#VALUE!`. XLOOKUP is left out: a probe around it
(`ISERROR(XLOOKUP(…)+0)`) evaluates the call twice, so its earlier draws would be taken twice. Inside a callback or
beside array criteria each call settles its own range, as the `LET` form does.

## Scope left open

Earlier draws other than a whole `RAND()` (`RAND()+1`, `RANDBETWEEN`, a draw inside a choice), earlier array criteria,
XLOOKUP and other calls keep main's reading, as Codex's design consult advised (an owner decision for the general case).

## Tests

- `tests/engine/test_earlierScalarDraws.ts`: the rule, permitted and refused.
- `tests/engine/test_rangeErrorAfterDraw.ts`: each permitted formula answers and draws as its `LET` form; an earlier
  error stops later draws; refused forms keep main's answer and draws.
