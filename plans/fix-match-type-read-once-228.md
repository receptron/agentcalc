# fix: MATCH over an array of lookup values calculates its match type once (#228, part 1)

## Problem

`matchCallOverArray` (arrayMatchType.ts) evaluates MATCH's match type to decide how the call is lifted over an array
of lookup values. When truncation already gave the type it would be read as, it returned null and left the expression
for the lookup to evaluate again, so `=MATCH({2},{1;3},2.4*RAND())` drew twice and answered by the second draw, and
a RAND after the call in the same formula got a later draw.

## Decision (Codex consult posted on #228)

The first of the consult's six steps for #228: a match type written as -1, 0 or 1 is left without being calculated;
any other one that calculates to a finite number is rewritten as the number it is read as (`arrayLookupMatchType`), so
the lookup reads a literal. The literal guard ends the rewrite, which the evaluator runs again on the rewritten call.

A match type that is not a number, or not finite, is still left to the call, as before (the consult's step 6). The
computed table arguments, TRIMRANGE, GLM/TREND and AGGREGATE parts of #228, #226 and #196 are later steps.

## Verification

- `tests/engine/test_lookupNumberText.ts`: canonical literals are never calculated; other match types are calculated
  once and rewritten (both signs, below and above 1); non-finite numbers left; end to end, the answer follows the
  first draw and a trailing RAND gets the second draw, for one and for several lookup values. The new tests fail on
  main.
