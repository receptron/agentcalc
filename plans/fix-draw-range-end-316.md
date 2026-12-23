# fix: a range argument ending at a call that draws is an error (#316)

## Problem

`=COUNTBLANK(A1:RAND())` answers 0 where `=COUNTBLANK(A1:0.5)` and `=ROWS(A1:RAND())` answer #VALUE!. A range place's
argument is evaluated ahead for the error it is (`computedRangeError`) only when it answers alike again; a draw is
declined, and COUNTBLANK, the criteria functions and XMATCH then read the range in a way that hides the error.

## Fix

- `endsAtValueCall` (src/engine/valueCallRangeEnd.ts, pure): the whole argument is one range chain, with no name or union
  operand (read as a whole, its sheets and areas unknown there), whose calls are all
  built-ins answering a value, never a reference (not IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA, INDEX,
  OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY, XLOOKUP, TAKE or DROP), read with every engine error literal.
- `readsFirstAt` (rangeArguments.ts): every argument before the place is decided ahead and calls nothing (`callsNothing`:
  a literal, a reference or a name), and none the call reads as one value before it is an error the call answers first.
  An earlier call is not run ahead at all: a call could draw where the shared list does not see it (SAMPLE, a database
  criterion's cells, a function handed by name), and running it ahead would run it twice. Review found these one at a time, so the
  rule names what may come first rather than what may not. Only then is the draw the call's first, as Excel reads left to
  right.
- `computedRangeError` evaluates such an argument once, at the call's pre-pass, and answers its error (#VALUE! when it
  is none). The handler is then never run, so the range takes its draw once per evaluation of the call, as ROWS does.

## Left as it is

- A range after an argument that calls anything (`XMATCH(SUM(A1),A1:RAND())`, `MATCH(ABS(-1),A1:RAND(),0)`) keeps
  main's reading and draws.
- A call the engine evaluates twice (inside IFERROR around LET, AGGREGATE, or an XLOOKUP or ANCHORARRAY under IFERROR)
  takes the draw twice, as ROWS and SUM
  over the same range do on main.
- A range whose other operand is a choosing call, a bare LAMBDA, a signed or bracketed calculation (`A1:-RAND()`),
  OFFSET's own reference argument, and criteria draws skipped once a later range is known bad keep main's reading.
- Adding SAMPLE, LHS and RANDOM.DRAW to the shared list of calls answering anew is a separate change.
- A chain whose choosing or reference call the engine resolves before reading the formula (`SQRT(RAND()-0.5):IF(RAND()<0.5,A1,A2)`)
  takes that call's draw first, as main does; the value operand then takes the next draw, so the range is an error
  with both draws taken, where Excel takes the left operand's draw first. Reordering the resolution is a separate change.
- An endpoint main declined to read ahead for a reason other than a draw (an OFFSET of a calculation, a workbook
  function nested in a built-in, as in `A1:SUM(MYFUNC())`) is an error by the same rule.
- A call answering the range's error skips its later arguments, and their draws, as it does for a range that is bad
  without drawing (criteria, HAS, XMATCH's and XLOOKUP's modes).
- An argument naming, anywhere, a sheet the workbook lacks, a span of sheets, or a sheet beside `:` keeps main's
  reading (`namesOnlyKnownSheets`): its #REF! comes first and takes no draw.
