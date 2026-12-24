# fix: AGGREGATE's reference form takes drawn arguments as bound by LET (closes #196)

## Problem

What #196 still listed: AGGREGATE's reference form (functions 1–13) calculated an argument that answers anew more
than once. With a workbook function K answering 10, 20, … on each call, `AGGREGATE(9,6,A1:A4,K())` called K three
times and summed the third answer. With built-in draws, measured beside the same arguments bound by `LET` (answer,
and the draw a trailing `RAND()` follows):

- `readFourth` read the fourth argument ahead to tell its kind, and the inner function read it again
  (`AGGREGATE(9,4,RANDARRAY(2),RANDARRAY(2))` took a draw more);
- the read ahead drew the fourth before the third (`AGGREGATE(9,6,RANDARRAY(2),RAND())` answered from swapped draws);
- with errors left out, `withoutErrors` calculated the argument, wrote a one-cell answer back as its text, and the
  inner function drew it again.

## Change

`LET` binds each such argument once, in written order, before the call reads anything. AGGREGATE now does the same,
through the same mechanism:

- `aggregateDrawnValues.ts` `drawnPlaces`: the arguments that may answer anew (`evaluatesAlike` false), but only when
  every one of them passes `isDrawnValue` and every argument can draw only through a call it writes
  (`drawsOnlyAsWritten`: each call a kept built-in or a workbook function, so no Database function, whose criteria cells
  are calculated in the call; no function handed by name or LAMBDA; no `SAMPLE`, `RANDOM.DRAW` or `LHS`, which draw from
  the stream when unseeded and are not on the draw list); otherwise none, and the call reads all its arguments as before. The guarantee is limited to calls
  so admitted. `isDrawnValue` permits a text that calls (a call `writtenNames` opens) a drawing built-in or a workbook function, every call it makes known and passing the evaluator's own count check (`passesCountCheck`: its empty-argument refusal, then the registered bounds on the handed arguments; a count only a handler refuses is a call that may draw, bound as LET binds it)
  (error literals blanked at their width, so a name after one is read), writes no range, spill, sheet or grouped list outside a workbook
  function's arguments (what such a call is given cannot make it answer a reference; error literals are no reference
  sign; `IF (` is a call), chooses no callable (LET keeps such a choice as text), draws no chart, and in which every
  other name is one `keepsReading` permits, or no reference is written at all (so a choice or lookup in it picks only
  values; `INDIRECT` and Database functions stay out). It deliberately turns away some value-only texts (a local LET
  name, a range inside arithmetic): those calls keep main's reading.
- `aggregate.ts`: for functions 1–13, each such argument is calculated once, in written order, with `shapedValueOf`
  (LET's reading: blanks and one-cell tables kept), held with `withValuesHeld` (LET's `LET.VALUE(n)` holding), and the
  call runs as before over the held texts. So every reader (blanks, errors, options, the fourth argument's kind, a
  refusal) sees the value exactly as it sees a name LET bound.
- `keepsReadingOf`: `keepsReading`'s rule for one name, exported for the predicate.

A text that may draw is taken as drawing whether or not the draw is taken (`IF(TRUE,"2",RAND())`): that is what LET
does with it, and the answer equals its `LET` form; only texts that answer alike are read as before.

## Decided with Codex, not changed

- A computed argument that answers alike (`SEQUENCE(3)`) is still calculated more than once. No answer can differ;
  keeping it would move evaluation timing for spills, diagnostics and blanks.
- A choice of references (`IF(RAND()>0.5,A1:A3,B1:B3)`) stays with #279.
- A call with a drawing argument `isDrawnValue` turns away is read as before: one that writes a range or a reference
  beside a call that may answer one (`RANDARRAY(2)*SUM(A1:A2)`, `RANDARRAY(2)+INDEX(A1,1)`), names a LAMBDA's
  parameters or a local LET name (`MAP(RANDARRAY(2),LAMBDA(z,z))`, `LET(z,RANDARRAY(2),z)`), chooses a callable,
  draws a chart, or holds a call the evaluator refuses for an argument written empty, whose earlier operands it may
  still read ahead (`RANDBETWEEN(RAND(),)`), or is nested past Excel's limit of 64 brackets (the per-call scans
  would grow with the depth). A name spaced from its bracket (`RAND ()`), or written inside an array constant (`{RAND()}`), is no evidence
  of a draw. Beyond those, a text that writes a drawing call but is refused before any call in it is calculated (a
  count only a handler refuses, `RAND()#`) answers as LET does, not as main did: decided with Codex (rows 9 and 27). Recorded in a
  follow-up issue.
- Existing differences from `LET` that this change does not touch: a drawing choice of a workbook call over a union
  (`IF(RAND()>0,2,K((A1,B1)))`, resolved by the union reading first) and a LAMBDA in brackets (`(LAMBDA(RAND()))`)
  answer as on main.

## Verification

- `tests/engine/test_aggregateDrawnValues.ts`: the predicate both ways (error literals, a spaced call bracket, workbook
  calls over ranges and other sheets, grouped lists, spills, charts, callbacks).
- `tests/engine/test_aggregateDrawnTables.ts`: functions 1–13 × options 0–7 × drawn tables, one cell and scalars, and
  further drawn arguments (blank padding, error literals, choices, slices) across call shapes, each against its `LET`
  form, the answer compared on its own and the next draw read past an error; a refused call; a tiny negative value; an
  untaken draw; the spill a drawn argument reads ahead of a reference; workbook calls. Red on main's source, and red
  with the drawn argument calculated twice.
- `tests/engine/test_aggregateReferencesReadOnce.ts`: two pins of main's extra draws now equal their `LET` forms; its
  stub context answers the held call as the engine does.
- Scratch differentials: AGGREGATE calls over arguments that draw nothing answer as on main; the grid of all options
  0–7 matches `LET` on the branch.
