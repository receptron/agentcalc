# A reader over an INDEX whose positions are computed with a call answering a reference reads its area once (part of #279)

## Problem

`=SINGLE(INDEX((A1:A2,A3:A4),{1;2}+0*INDEX(A1,1),1,IF(RAND()<0.5,1,2)))` drew the area twice and answered from the
second draw; ROWS, AGGREGATE's k, ISREF and TRIMRANGE drew twice too. The reader reads its argument for a reference in
a scope of that INDEX call, which keeps the area under a key made of the call's arguments as written. Before the call
is taken element by element, `referencedOperands` writes the inner call among the array operands as the reference it
answers (`{1;2}+0*A1`), so the call's arguments, and with them the key, change: the calculation found nothing kept and
drew again.

## Change

What is PERMITTED, all else as before: when `referencedOperands` rewrites a call that is the innermost scope's own
argument, the same cell's, `carryReadAheadThroughRewrite` moves that scope to the rewritten call and renames each kept
key argument by argument (`rekeyedCall`, its own module). The renaming is built on first use and is linear in the
call's length, so a wide call rewritten outside any reader costs nothing extra. A rewrite that is not one whole call of the same name with as
many arguments renames nothing.

## Left out

- The rewritten-choice pin in `test_decidingOperandsReadOnce.ts` (a choice whose branch is rewritten before the call is
  taken element by element): a different mechanism; a later piece of #279.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: ROWS, SINGLE both ways, AGGREGATE's k, ISREF, TRIMRANGE, a reader through a
  choice, positions by column: one draw (red with the call site reverted); another occurrence draws its own; a call
  outside a reader as before.
- `tests/engine/test_readAheadValues.ts`: the carry is taken only by the scope reading the call, in the same cell;
  `rekeyedCall` renames only for one whole call of the same name and count.
- Old (main) and new compared over generated non-volatile INDEX calls whose positions are computed with INDEX or OFFSET
  calls, under value, reference and aggregate readers and wrappers: no grid differs.
