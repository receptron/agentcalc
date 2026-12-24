# INDEX over a union reads its area once when taken element by element (part of #279)

## Problem

`=INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.5,1,2))` is taken element by element over its positions, and every
element's call read area_num again: the area was drawn once per element, so one answer could mix the two areas
(`3, 2`), and `SUM` of it summed cells of both.

## Change

- `arrayIndexArea.ts` (new): `indexCallOverArray`, the INDEX call with its area_num written as calculated when a
  reference is written as a reference or union, a position is an array and the area is not written as a plain number,
  as `arrayMatchType.ts` does for MATCH's match type. A number is written as the whole area it picks (0 below the
  first, one past the last beyond it, which INDEX answers with the same errors), an error as its code, a text or a
  logical value as itself (the shared `writtenTextOrLogical`). A call with any argument naming a sheet the workbook lacks
  (which fails the call before its area is read), an area that could answer an array (`INDEX(A1:A2,2)`), and any call whose reference is not written as one (an array, which takes no
  area) are read as before, per element.
- `evaluator.ts`: the MATCH rewrite and the INDEX rewrite go through one table of calls rewritten over arrays.

## Left out

Where a reference is asked of such a call (`ISREF(INDEX(…))`), `pickedIndexReference` reads the area ahead for its
error before seeing the positions lift; skipping that reading changes which error a caller answers (`AREAS` of it
answered the area's error and would answer 1), so the reading stays and the area draws more than once there: twice
in `ISREF`, `ROWS`, `CELL`, `AREAS` and AGGREGATE's k, and more where the call ends a range
(`A1:INDEX(…,RANDBETWEEN(1,2))`), which reads it again.

## Verification

- Old and new answers compared over INDEX-over-union calls in several callers (plain, `ISREF`, `SUM`, `ROWS`, a range
  operand, `COUNT`, `ISERROR`, AGGREGATE's k, `IF`, `SUMPRODUCT`, arithmetic, `CELL`, `AREAS`, `TRANSPOSE`), positions
  in rows, columns, both and as a range, and areas of every kind: every difference is a formula whose area draws.
- `tests/engine/test_indexAreaReadOnce.ts`: the drawn area picked once, summed, erring; areas that do not draw answer
  as written.
