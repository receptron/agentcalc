# fix: a computed range argument read ahead of a call is not calculated again by the call (#228, part 2)

## Problem

`computedRangeError` evaluates a computed argument at a range place before the call, to find the error it is (only
when the argument answers alike when evaluated again). The handler then evaluated it again: `VLOOKUP`, `HLOOKUP` and
`MATCH` with `(1,CONCAT("a","b"),1)` ran CONCAT twice, and SORT and SEQUENCE the same way. Answers did not change;
each argument was calculated twice per call.

## Decision (step 2 of the Codex consult posted on #228)

The value read ahead (kept with its blank elements) is kept for the call, by the argument's text, when it is not an
error; the handler's readers that can rebuild their own reading from it exactly take it from there instead of
calculating again (`computedRangeReads.ts`):

- `evaluateFormula`, `evaluateValue`, `evaluateKeepingBlanks`, `getCalledTableKeepingBlanks`, `getRangeGrid`;
- the flat range and criteria readers (`getRangeValuesRaw`, `getRangeValuesKeepingBlanks`, `getCriteriaRangeCells`),
  only for a call that answers a table, as those readers evaluate nothing else.

`evaluateTable` and `evaluateTableKeepingBlanks` stay on their path, since the value read ahead has lost a one-cell
table's shape; reference, sparse and other specialised readers stay too. Nothing is kept across calls.

The pre-read now reads with `evaluateKeepingBlanks` where it read with `evaluateValue`; only whether it is an error
decides anything, and the two agree on that.

## Verification

- `tests/engine/test_computedRangeReadOnce.ts`: CONCAT, SORT and SEQUENCE at the table place of VLOOKUP, HLOOKUP and
  MATCH are calculated once (each case calculates twice on main), and every function with range places answers as on
  main for values, errors, error order, blanks and shapes at each place (answers recorded on main).
- The existing lookup, criteria, blank-element, one-cell array and range-error suites.

## Left open

XLOOKUP's shape check, search and answer read its lookup array through the readers that serve the kept value; with
only blank cells beside the formula it still calculates it more than once, through a reader left on its path. An
argument whose written text the call rewrites before reading (`=COUNTBLANK(IF(TRUE,SEQUENCE(3)))`) is not found and is
calculated again. A value is kept only when every name written in the argument (outside literals) is a reference, a
logical or a call of a built-in function that answers alike, is not SPARKLINE and is not a database function
(`keepsValue`, `keptCall`: a database function evaluates its criteria cells' formulas, which may draw a chart): a bare name may be
a callback the call invokes (`MAP(x,RANDBETWEEN)`, `BYROW(x,SPARKLINE)`), and a chart is drawn by each calculation,
the cell showing the last one drawn. A value is kept only when reading it ahead made no random call in the cell (`randomCalls.ts`, the
counter RAND and its kin advance): a SAMPLE with no seed, or database criteria holding RAND, draw without a volatile name
written in the argument. A key ignores brackets around the whole argument, so
`(SEQUENCE(3)+0)` is found as `SEQUENCE(3)+0`.

Steps 3 to 6 of the consult (TRIMRANGE, GLM/TREND scalars, AGGREGATE's reference form, the one-cell lifting fallback
and the remaining MATCH cases); #228, #226 and #196 stay open.
