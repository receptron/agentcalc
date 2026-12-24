# fix: count SAMPLE, RANDOM.DRAW and LHS as draws (part of #228)

## Problem

`answersAlike.ts` lists the calls that answer anew (`RAND`, `RANDBETWEEN`, `RANDARRAY`, `NOW`, `TODAY`). Every rule
that keeps an argument's reading, or refuses to read one ahead, asks that list. `SAMPLE`, `RANDOM.DRAW` and `LHS`
draw from the same stream when their seed is left out (`seed-arg.ts`, `nextStream`), but are not on it, so an argument
calling one is read ahead, the reading is then refused (`readKeeping` sees the draw), and the call reads it again.
Measured beside the argument bound by `LET`: `=XLOOKUP(1,A1:A3,SAMPLE(A1:A10,3))` answered from the fifth draw (LET:
the first), `ROWS(LHS(1,3))` took two draws, `SUM(TRIMRANGE(SAMPLE(A1:A10,3)))` seven.

## Change

Add the three to `ANSWERS_ANEW`. A seeded call repeats, but the text cannot always tell whether the seed is given (a
cell, a calculation), so every call counts; a seeded one loses only the reading-ahead savings, and answers as before.

## Left in #228

From the Codex consult posted on #228: a one-value draw at a range place (`COUNTIF(RAND()/0,1)`), a draw written
twice or beside a callback, Database criteria, compound operands, and MATCH's match type.

## Verification

- `tests/engine/test_streamDrawsRecognised.ts`: ten readers × four stream draws against the `LET` form (answer and the
  next draw); seeded controls. Red on main's source.
- `tests/engine/test_computedRangeReadOnce.ts`: the pin of main's double reading of `SAMPLE` now compares with its
  `LET` form; `tests/engine/test_trimRangeReadOnce.ts`: its two `SAMPLE` pins of main's double reading move to the new
  suite as `LET` comparisons.
