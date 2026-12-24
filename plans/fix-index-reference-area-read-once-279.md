# INDEX read as a reference reads a drawn area_num once when it lifts (part of #279)

## Problem

`=ISREF(INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.2,1,2)))`, the issue's second example: a reference reader (`ISREF`,
`ROWS`, `COLUMNS`, `AREAS`, `CELL`, AGGREGATE's k) asks `pickedIndexReference` for the call's reference. It reads
area_num for its error, then sees the positions lift and leaves the call to be taken element by element, where
`indexCallOverArray` reads area_num again: the area was drawn twice and the answer came from the second draw.

## Change

- `readAheadValues.ts` (new): a reader opens a scope around its reading of one argument and its calculation of that
  same argument, and nothing else (`referenced` in `workbook-info.ts`, which `ISREF`, `CELL` and AGGREGATE's k read
  through; ROWS / COLUMNS in `lookup.ts`; AREAS in `reference-calls.ts`), entering and leaving it in place so a chain
  of readers across cells costs no more stack than on main. What is PERMITTED, all else refused:
  - a value is kept only in such a scope, and only where the argument is the INDEX call itself (case and spaces aside).
    Any other INDEX evaluated while the argument is calculated is written within that call, so it is never written
    alike and cannot take the value;
  - it is taken in the innermost scope only, once, earliest first, and is gone when the scope ends.
    A first design kept values per function call and by text alone; review found a call written alike elsewhere taking
    them (another argument, a mode resolved into the same text, a text literal), so the handoff was narrowed to one
    argument of one reader.
- `referenceCalls.ts`: INDEX lifting over its positions goes to `liftedIndexReference`, which keeps the area its
  reading found once that reading found no error; `areaNumberAt` reads the area, taking first a value an earlier reading
  of the same call left in scope. The area is still read first, so the error a caller answers is unchanged (skipping
  the reading turns `ROWS(…,3)`'s `#REF!` into 1). An area written as a plain number, which the element-by-element call
  never reads, is not kept. INDEX at fixed positions keeps main's path through `pickedIndexReference`, so a chain of
  cells through it costs no more stack.
- `evaluator.ts`: the lifted call's `evaluate` takes a value kept for that call and argument, the last argument written
  alike when two are, before calculating it.

## Left out

- Readers that read and calculate the argument in separate places, or read other arguments in between (`OFFSET`,
  `TRIMRANGE`), keep nothing and draw as on main, as do readers that open no scope (`ROW`, `COLUMN`, `SINGLE`).
- An area that reads ahead to an error is kept by no one, since that error is then the answer for most readers; where a
  reader still takes the call element by element (AGGREGATE's k with area 0) it is drawn again, as on main.
- A range ending in the call (`A1:INDEX(…)`, which answers `#VALUE!`), positions written as a bare range
  (`INDEX(u,A1:A2,1,area)`), and positions the evaluator rewrites before taking the call element by element
  (`{1;2}+0*INDEX(A1,1)`, whose rewritten call no longer matches the key) are read as on main.
- The other residuals listed on #279.

## Verification

- Old and new answers compared over INDEX calls in reference readers, aggregates, ranges and callbacks, with positions
  in rows, columns, both and failing, references as unions, ranges, arrays and missing sheets, and areas of every
  kind that draw nothing: no difference.
- `tests/engine/test_indexAreaReadOnce.ts`, by example: ISREF, ROWS, AREAS, CELL and AGGREGATE's k draw once and
  answer from that draw; selected cases (OFFSET, TRIMRANGE, a rewritten position) are pinned to main's answers and
  draws. `test_readAheadValues.ts`: the scope rules.
