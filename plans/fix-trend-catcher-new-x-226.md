# fix: TREND decides a catcher, IFS or SWITCH new x once (part of #226)

## Finding

`TREND`'s new x is read once to tell whether it is one value or a table and again for its value. An `IF` or `CHOOSE`
written only with literals and cell-free calls is already calculated once (`decidesAhead`), but `IFERROR`, `IFNA`,
`IFS` and `SWITCH` at the top, and `NA()` or `IFS`/`SWITCH` inside, were not: the second reading drew again.

## Fix (design from the Codex triage consult on #226)

- `aggregateCalculated.ts`: `isCellFreeChoice` takes the set of calls it permits, `CELL_FREE_CALLS` by default (AGGREGATE
  unchanged).
- `regression.ts`: `decidesAhead` accepts `IF`, `CHOOSE`, `IFERROR`, `IFNA`, `IFS` and `SWITCH` at the top, in any letter
  case, over the cell-free calls plus those and `NA`; no array constant, no cell read. The value is converted as an IF
  of literals already is (a text "5" reads as 5), not as a `LET`-bound value (#VALUE!), which keeps the direct reading.

## Checked

- Generated new x (catchers, `IFS`, `SWITCH`, nested, lower-case, spaced, malformed) over three fits, scripted draws, old
  against new against `LET`: every changed answer and draw count equals `LET`'s, except where the choice is a text or
  logical, where it equals the direct conversion of the first draw's choice (as `IF(RAND()<0.5,"5",-1)` already reads).
- `isCellFreeChoice` with its default set against the old one over generated texts: identical.
- A cell read in the condition (`IF(A1+RAND()<1.5,5,6)`) and one-cell computed tables are left for a later increment.
