# fix: a one-value lookup array that is a Database call or a chart is calculated once (#824)

## Finding

The evaluator reads a range place's argument ahead for the error it may be (`errorAtRangeArgument` →
`computedRangeError` → `rangeReadingOf().evaluate`, `argumentReadAhead.ts`), and keeps the value for the call only
where `readKeeping` permits: never for a Database call or a chart (`keptCall`, `DRAWS_A_CHART`), nor after a draw.
`lookupCells` (`functions/lookupReading.ts`) then read a one-value lookup array through
`getCalledTableKeepingBlanks`, which calculated it again.

## Change

- `rangeReadingOf` notes each value it reads anew at a range place in a per-call map (`rangePlaceReads`,
  `evaluator.ts`), kept or not; the handler sees it as `FunctionContext.readAheadTableOf` (`readAheadTableIn`), which
  answers only where that text was read once for the call and no other argument of the call is written alike, so the
  value is that argument's own reading. No text is matched inside another argument: a copy there is its own occurrence,
  calculated by its own place. `keptTableOf` and `writtenOnce` are unchanged.
- `lookupCells` searches a one-value lookup array (`isOneValueLookupArray`) as that value where one was read ahead,
  else reads it as before. Tables and references are read as before.

## Left out

- Values kept for other readers are unchanged: `keptCall` still refuses Database calls and charts for every other
  reading, where the value may stand for a reading that is not of one value.

## Verification

- `tests/engine/test_lookupArrayReadOnce.ts`: the issue's rows answer as before with one DSUM / SPARKLINE call; an
  erroring DSUM answers its error with one call; a computed criterion drawing per row draws once, the answer from those
  draws and the formula's later `RAND()` the next draw; kept one-value arrays answer as before. Red on main for the
  call counts and the draws.
