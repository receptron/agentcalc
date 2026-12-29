# fix: an OFFSET whose reference a choice computes reads as its reference at a range end (#638)

## Finding

`resolveReferenceCalls` (referenceCalls.ts) reads a formula's reference calls ahead beside a choosing call only where no
call computes an OFFSET's reference (`computesAnOffsetBase`, #346): read ahead, a base answering an error or a value
would lose OFFSET's own error. So `=SUM(OFFSET(IF(TRUE,A3),0,0):A4)` kept the OFFSET as a call beside `:`, which the
range read as `#VALUE!`, though `=OFFSET(IF(TRUE,A3),0,0)` alone answers A3.

## Fix

Stated as what is permitted; any other formula is read as on main.

- `computedOffsetTree.ts` (pure): the OFFSET call is read as a tree from the evaluator's own tokens
  (`evaluatorFormTokens`): calls (a word with its `(` straight after it), cells on Excel's grid, ranges of two cells,
  bracketed groups, written numbers and logicals, and one comparison of two operands. Any other token (a space, a
  sheet, a name, text, an error, an array, arithmetic, an empty argument) leaves no tree, and the formula is read as on
  main.
- `computedOffsetRule.ts` (pure): `mayResolveComputedOffset` judges that tree by what is permitted: the call is OFFSET;
  every call answering a reference is IF, IFS, CHOOSE, SWITCH, INDEX or OFFSET; each argument it decides by (a
  condition, a CHOOSE index, SWITCH's value and cases, INDEX and OFFSET positions and moves) is written numbers and
  logicals, at most one comparison, or IF, IFS, CHOOSE, SWITCH, AND, OR or NOT over such; each argument it answers is a
  cell, a range of two cells or such a call, and a bracketed group only as INDEX's area. No name is permitted, so LET
  is not (review round 7: an alias bound in a LET binding read the formula's own cell as a value).
  Such a call reads no cell's value (so no circle closes and no text is coerced against the clock's year), draws
  nothing, charts nothing and calls nothing back.
- `isPermittedContext` (same file): the formula around those OFFSETs is judged as a tree too, by what is permitted
  (review round 9, after rounds 7-9 each found a new form around a permitted OFFSET: a sheet, an intersection, a
  choice ending in another reference call, a catcher ending another range). The cell's whole formula, as the
  evaluator holds it (`rootFormula`, after the normalizing done to every formula: `@`, `SINGLE`, intersections, whole
  columns and rows, chained or spaced `:`, TAKE/DROP range ends), must be one call of SUM, ROWS, COLUMNS,
  COUNT, COUNTA, COUNTBLANK, AVERAGE, MIN or MAX, each reading every argument whole, over arguments that are cells,
  ranges, written values, permitted OFFSETs or ranges ending in them. A sheet, a space, a catcher, an operator, a
  choice or any other call around it reads the formula as on main. The tree reads calls and logicals only when spelled
  in ASCII and stops at Excel's nesting limit (round 8). A call that is only a piece of the cell's formula, which the
  evaluator reads on its own, is read as on main: on its own it cannot see a range or call beside it (round 10). Nor is
  text a later step derives from that formula (a choice ending in a cell written as that cell). Forms the normalizing
  produces answer as the formula written out (review round 11, pinned). A formula holding a reference call outside its computed
  OFFSETs (a plain OFFSET at the other end) is also read as on main.
- `referenceCalls.ts`: `readsAheadBesideChoice` reads the formula's reference calls ahead, as it would with no computed
  base, when a reader (`referenceOf`) is given, the formula is a permitted context, and no outermost computed OFFSET is
  in a call refused for its argument count (`standsUnread`). Within a permitted context no OFFSET is in an untaken
  branch or run on from a name or sheet, so those earlier checks are subsumed.
- `computedOffsetResolution.ts`: the outermost such OFFSETs are resolved first, each whole and once; only then are the other
  reference calls resolved. Where any of them names no single reference (an unmatched IFS or SWITCH, an unknown name,
  an untaken IF with no other branch, a move off the sheet), the whole formula is left as written, so it answers as on
  main and no other reference call is read ahead.

## Accepted

- Resolved ahead, a permitted OFFSET's own calls (only those listed above, which have no effect but their answer) may
  be called where main calls none: where an earlier range end fails first, main's reading skipped the base, or the
  formula is then left as written.

## Checked

- Round 12, the normalized forms of review round 11 (`TAKE(..):`, an intersection, `SINGLE`, `@`, whole columns and
  rows, chained and spaced `:` beside the call): each answers and works as the formula written out.
- Round 11, as round 10 below plus a permitted call beside another range, sum or call (each of review round 10's
  forms): every such formula answers and works as on main, and the permitted whole formulas keep their answers.
- Round 10, as rounds 8 and 9 below plus catchers ending another range, `FORMULATEXT` of the formula's own cell and
  nested OFFSETs: same results; a refused formula's answer never changes.
- Round 9, as round 8 below plus intersections in either order, a choice ending in OFFSET or INDIRECT beside the
  computed OFFSET, a choice ending in a cell, and a call spelled with a non-ASCII letter: the same results, and none
  of the round-8 contexts changes an answer.
- Round 8, the tree rule against origin/main over generated formulas (the earlier bases and places, plus LET aliases of
  the formula's own cell inside a LET binding, bracketed and spaced calls, chained comparisons, empty arguments, and
  places with `Sheet2!`, a quoted sheet or a missing sheet on the other end), on both grids: every changed answer equals
  the formula with the reference written out; every added draw or clock read is one the written-out formula makes too;
  no formula with a LET or name in the OFFSET, a sheet, a space, a chained comparison or an empty argument changes its
  answer. Where a sheet stands on the other end, a range end may still be read through the reader alone, as review
  round 6 noted, with main's answer.
- Generated range ends and other places over computed bases (permitted and not: cells deciding, text cells, catchers,
  draws, INDIRECT, missing sheets, the formula's own cell), moves including cells, failures and a choice, in places
  including a failed left end, an arity-refused outer call, untaken and taken branches, an earlier `NA()`, `IFERROR`,
  `AREAS` and `COUNTBLANK`, on two grids (one with a text date and a cell reading the formula's own cell), old against
  new: every changed answer equals the formula with the base's reference written out; no draw or clock read is added;
  where an answer is unchanged, only the permitted calls are called more often.
- Review round 7's repros keep main's answers and counts: a LET alias of the formula's own cell inside a LET binding
  (through IF, IFS, CHOOSE, SWITCH and a nested LET), `COUNTBLANK` and `COUNTIF` over `Sheet2!A1:` or a missing sheet
  before a computed OFFSET.
- Review round 6's repros keep main's answers and counts: a spaced call in a LET binding, a sheet-qualified OFFSET,
  and an OFFSET after a full-width digit.
- Review round 5's repros keep main's answers and counts: a LET binding to a name run on with a cell, taken or in an
  untaken branch; an outer OFFSET failing over a computed inner one beside other calls; an OFFSET run on from a name.
- Review round 4's repros keep main's answers and counts: a failed or held computed OFFSET beside a successful one or
  beside other reference calls, a chosen union or a range of a name in a LET binding, and a cell run on from a digit or
  dot in a condition.
- Review round 3's repros keep main's answers and counts: a LET binding or answered comparison reading the formula's
  own cell after a failed left end, and unmatched or unnamed references (`#N/A`, `#NAME?`, `COUNTBLANK`'s 0).
- Review round 2's repros keep main's answers and counts: a failed left end, a refused outer call, text cells in
  positions, and pure handlers where the range is reached.
