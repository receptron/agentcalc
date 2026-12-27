# fix: a LET range end bound to a choice answers the reference it names (#789)

## Finding

Beside `:`, `passedReference.ts` passed a LET through only when every bound value was a plain reference
(`plainLetReference`). A LET binding a choosing call (`LET(x,IF(TRUE,C1,A1),x)`), a catcher or an `INDEX` passed nothing,
so the range read the LET's value: a blank cell's 0 joined to `:A5` read as a time, a number as `#VALUE!`.

## Fix

- `writtenLetEnd.ts` (pure) states what is permitted, after two review rounds found cases slipping past purity checks:
  a LET calling only choosing and logical functions (IF, IFS, CHOOSE, SWITCH, IFERROR, IFNA, AND, OR, NOT, LET) over
  cells, literals and bound names, writing no range and naming no sheet; and a formula holding no intersection
  (`mayIntersect`), which the splice beside `:` would drop (#842).
- `answeredReferences.ts`: `decidedLetReference` writes such a LET's names in place (`letWrittenInPlace`, choices
  decided) and accepts one cell; it is handed to the passing reader as `letReference`, switched off by `choiceRanges.ts`
  where the formula may intersect.
- `passedReference.ts`: `letPassed` falls back to that cell where the plain form declines, still only when the LET
  answers what the cell does (`answersAgree`).

## Checked

- Generated LET range ends (references blank, filled, a range, on Sheet2; IF, CHOOSE, IFS, SWITCH, catchers, cell
  conditions, drawn and error conditions; nested and chained LETs; values; four places), old against new: every changed
  answer equals the formula with the reference written in the LET's place; drawn decisions are unchanged.
- Left as before: any LET calling another function (draws, callbacks, samplers, charts, date parsing, INDEX, …), one
  writing a range or naming a sheet, one in a formula that may intersect, and a LET end whose cell holds an error, which
  `answersAgree` declines for the plain form too (#841).
- Not changed here: a choosing, catcher or LET range end beside an intersection drops the intersection, as the IF and
  plain LET ends already do on main (#842).
