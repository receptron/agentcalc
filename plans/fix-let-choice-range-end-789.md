# fix: a LET range end bound to a choice answers the reference it names (#789)

## Finding

Beside `:`, `passedReference.ts` passed a LET through only when every bound value was a plain reference
(`plainLetReference`). A LET binding a choosing call (`LET(x,IF(TRUE,C1,A1),x)`), a catcher or an `INDEX` passed nothing,
so the range read the LET's value: a blank cell's 0 joined to `:A5` read as a time, a number as `#VALUE!`.

## Fix

- `answeredReferences.ts`: `letRangeBy`'s reading (names written in place by `letWrittenInPlace`, choosing calls decided,
  reference calls by LET's own reference reader, only for a LET that answers alike, stand-ins first) is generalised to
  accept any sole reference, and handed to the passing reader as `letReference`.
- `passedReference.ts`: `letPassed` falls back to that reference where the plain form declines, still only when the LET
  answers what the reference does (`answersAgree`), and not where a bound name was read as a whole column (`x:x`, which
  the engine reads as `X1:X13` alone too; `readsBoundNameAsColumn` in `plainLetReference.ts`).

## Checked

- Generated LET range ends (references blank, filled, a range, on Sheet2; IF, CHOOSE, IFS, SWITCH, catchers, cell
  conditions, drawn and error conditions; nested and chained LETs; values; four places), old against new: every changed
  answer equals the formula with the reference written in the LET's place; drawn decisions are unchanged.
- Left as before: a drawn decision (#607 family), and a LET end whose reference holds an error, which `answersAgree`
  declines for the plain form too.
