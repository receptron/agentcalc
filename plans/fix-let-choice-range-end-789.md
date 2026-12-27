# fix: a LET range end bound to a choice answers the reference it names (#789)

## Finding

Beside `:`, `passedReference.ts` passed a LET through only when every bound value was a plain reference
(`plainLetReference`). A LET binding a choosing call (`LET(x,IF(TRUE,C1,A1),x)`), a catcher or an `INDEX` passed nothing,
so the range read the LET's value: a blank cell's 0 joined to `:A5` read as a time, a number as `#VALUE!`.

## Fix

- `answeredReferences.ts`: `decidedLetReference` writes the LET's names in place (`letWrittenInPlace`, choosing calls
  decided, reference calls by LET's own reader) and is handed to the passing reader as `letReference`. It reads only a
  LET that evaluating again changes nothing (no draw, clock, workbook function, callback handed by name or chart:
  `answersAlikeReadAhead` and `callsOnlyPureFunctions`), so it evaluates directly with no stand-in sketch first, and
  accepts only one cell: a whole column reaches it bounded to the used area and a bound name's `x:x` as column X, so a
  range answer cannot be trusted to be the written one.
- `passedReference.ts`: `letPassed` falls back to that cell where the plain form declines, still only when the LET
  answers what the cell does (`answersAgree`).

## Checked

- Generated LET range ends (references blank, filled, a range, on Sheet2; IF, CHOOSE, IFS, SWITCH, catchers, cell
  conditions, drawn and error conditions; nested and chained LETs; values; four places), old against new: every changed
  answer equals the formula with the reference written in the LET's place; drawn decisions are unchanged.
- Left as before: a drawn decision or callback (#607 family), a LET answering a range, and a LET end whose reference
  holds an error, which `answersAgree` declines for the plain form too (#841).
- Not changed here: a choosing, catcher or LET range end beside an intersection drops the intersection, as the IF and
  plain LET ends already do on main (#842).
