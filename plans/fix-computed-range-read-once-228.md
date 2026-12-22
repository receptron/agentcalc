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

XLOOKUP still calculates a computed lookup array more than once: its own handler reads it for the shape check, the
search and the answer (one read fewer than on main). A key ignores brackets around the whole argument, so
`(SEQUENCE(3)+0)` is found as `SEQUENCE(3)+0`.

Steps 3 to 6 of the consult (TRIMRANGE, GLM/TREND scalars, AGGREGATE's reference form, the one-cell lifting fallback
and the remaining MATCH cases); #228, #226 and #196 stay open.
