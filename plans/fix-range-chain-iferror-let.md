# fix: IFERROR, IFNA and LET beside the range operator answer their reference (#277)

## Problem

Beside `:`, Excel reads IFERROR and IFNA as their first argument's reference when it is no error, and LET as the
reference its calculation answers. The engine followed only IF, IFS, CHOOSE and SWITCH there (and INDEX, OFFSET,
INDIRECT), so `=SUM(A1:IFERROR(B2,1))`, `=SUM(A1:IFNA(B2,1))` and `=SUM(A1:LET(x,B2,x))` answered `#VALUE!`, and
`=COUNTBLANK(A11:LET(x,B12,x))` counted nothing. When the cell reached is blank, the blank-cell substitution wrote the
cell in without reading the chain again, so `=SUM(B2:IFNA(A11,Sheet2!A1))` was read as the time `12:00`.

Two places read a call beside `:` as a reference, and both asked `chosenAnswer` (unionCalls.ts), which follows IF, IFS,
CHOOSE and SWITCH, and LET only to a union:

- `resolveChoiceRanges` (choiceRanges.ts) rewrites a choosing call ending a range before the formula is evaluated; its
  call pattern named only IF, IFS, CHOOSE and SWITCH.
- `calledReference` (evaluator.ts) reads a call standing as a range operand while the formula is evaluated.

## Fix

Narrowed after review round 8 by the owner's decision: only IFERROR, IFNA and LET written directly beside `:` are
followed, in the forms below, read from their text; every other form, a nest included, is left exactly as on main,
so a nest costs what it costs on main. Earlier review rounds had followed these calls through nests and through
choosers, and each fix to that reading's cost or error handling uncovered another.

- `src/engine/passedReference.ts` (pure) permits:
  - IFERROR or IFNA of two arguments whose first is a plain cell (perhaps on a sheet; no range, call, operator or
    bracket). The cell is passed when the call does not catch its value (as its handler decides, `iferrorOutcome` and
    `ifnaOutcome` in choiceOutcome.ts) and the value is no error and no number that is not finite. When the call
    catches it, the second argument is passed if it is a plain cell or range whose cells hold no error. Otherwise
    nothing is passed.
  - LET whose bound values and calculation are plain references or names bound to them
    (`src/engine/plainLetReference.ts`, pure), within LET's registered argument count, with no end of a range read as
    a bound name (`x:x`, or `X1:X13`, which the whole-column bounding writes for `x:x`), passed when the LET answers
    what the reference does (`answersAgree`, `src/engine/answersAgree.ts`): same shape, same value in every cell, none
    an error or a number that is not finite.
  - Neither, when an argument is a reference to a sheet the workbook does not have (`namesMissingSheet`): the call
    keeps main's answer.
- The forms are read on the formula as the engine has written it by the time it reads a range: LET's names written
  in, a unary plus dropped, intersections and range chains resolved. So `=LET(x,B2,SUM(A1:IFERROR(x,1)))`,
  `=LET(f,IFERROR,SUM(A1:f(B2,1)))`, `=ROWS(A1:IFNA(+B2,1))` and `=SUM(A1:IFERROR(B1:B3 A2:C2,1))` are followed, as
  their IF spellings are; main answered `#VALUE!` for each. Keeping main there would need the text as typed, which
  the reader does not have.
- The rewrite ahead of evaluation skips every IFERROR, IFNA and LET when the text it reads (the formula, or a piece the
  evaluator reads on its own) still holds a bracketed operand beside any range operator, at any
  depth (`(A1):IFERROR(B2,Sheet2!A1)`, `(A1):D5:LET(x,Sheet2!A1,B2)`, `OFFSET(A1,ROWS((A1):IFERROR(B2,Sheet2!A1)),0)`)
  (`src/engine/groupedRangeEnd.ts`, pure). A chain naming a sheet keeps such brackets, and a reference written in would
  leave them round one operand, which reads as one row. It is decided once, on the formula as `resolveChoiceRanges`
  receives it, before any call in it is rewritten (a rewrite on another sheet writes brackets of its own). Brackets right
  after a name are its arguments (`ATAN2(1,2)`); after a space they group behind a name spelled as a cell on the grid,
  dollar signs or not (`B1 (A1)`, `$B$5 (A1)`, `LOG10 (A1)`), and are arguments behind any other (`OFFSET (A1,0,0)`). The test is
  deliberately coarse: a call elsewhere in such a formula keeps main's answer too (`(S!A1):OFFSET(A1,ROWS(A1:IFERROR(B2,1)),0)`
  stays `#VALUE!`), the safe side of the narrowed scope. Where no sheet is named the brackets are gone before this
  reader, so `=SUM((A1):IFERROR(B2,1))` is 26. A formula the evaluator reads in pieces (a spaced call mid-chain) is
  judged piece by piece, and answers as its IF spelling.
- What is evaluated: only plain references, and a LET all of whose values are plain references. No call inside is
  evaluated ahead of the formula, so no draw is read and no nest is multiplied.
- `passingReader` (answeredReferences.ts) builds the reader from the evaluator context.
- `resolveChoiceRanges` (choiceRanges.ts), which rewrites a call ending a range before the formula is evaluated, also
  matches IFERROR, IFNA and LET and reads them by `directlyPassed`; any other call is read by `chosenAnswer` as on
  main. `calledReference` (evaluator.ts), the reader during evaluation, is unchanged: an IFERROR, IFNA or LET reaches
  it only where `resolveChoiceRanges` declined, and there main's reading answers, so a call reached through IF, IFS,
  CHOOSE or SWITCH, or in a form outside the permitted ones, answers as on main.
- The comment on `READ_AS_REFERENCE` (rangeOperandBrackets.ts) is corrected; the list itself is unchanged.

## Left open

- Nests and every other form are as on main: an IFERROR or IFNA whose first argument is a value, an error written
  as one, a range, a grouping or a call (`=SUM(A1:IFERROR(1/0,B2))`, `=ROWS(A1:IFNA(INDEX(F1:F9,8),D5))`), one
  reached through a chooser (`=SUM(A1:IF(TRUE,IFERROR(B2,1)))`), a LET binding a value or a call, or nesting a LET.
  These keep main's answers, `#VALUE!` for most, where their IF spelling would pass a reference.
- A reference holding an error is not passed: with `=1/0` in F8, `=ROWS(A1:IFNA(F8,D5))` keeps main's `#DIV/0!`
  where its IF spelling is 8.
- OFFSET or INDIRECT reached through a choice beside `:` (`=SUM(B2:CHOOSE(1,OFFSET(A11,0,0),B1))`) is not followed
  where the chain is rewritten ahead of evaluation; a blank cell reached that way is still read as a time, as on
  main. Separate root cause: the issue comment's second symptom. Hence "Part of #277".
- A LET binding an IFERROR or IFNA binds its value rather than its reference wherever the LET is read
  (`ROW(LET(x,IFNA(B2,1),x))` is `#VALUE!` on main).
- The bracket list in rangeOperandBrackets.ts is unchanged, so the cross-sheet bracketed chain
  `=SUM((B2):IFNA(A11,Sheet2!A1))` stays `#VALUE!`. Other bracketed chains do change (`=SUM((A1):IFERROR(B2,1))` and
  `=SUM((A1):LET(x,B2,x))` answer as their IF spellings).
- A range starting on row 1 with a bound name for a column (`LET(b,B5,B1:B9)`) is declined with the bounded whole
  columns it cannot be told from.

- Main reads a bracketed operand naming a sheet beside an OFFSET whose arguments hold a call read piece by piece as one
  row (`=ROWS((S!A1):OFFSET(A1,IF(TRUE,11),0))` is 1 on main, 12 in Excel). A formula declined here whose OFFSET
  argument holds a permitted call reaches that reading (`=ROWS((S!A1):OFFSET(A1,ROWS(A1:IFERROR(A11,1)),0))` is 1 where
  main errored). That reading is main's, at evaluation, and is left to its own fix.

## Verification

- `tests/engine/test_passedReference.ts`: `directlyPassed` with an injected reader in both directions (each permitted
  form, and every form outside them passing nothing); `passedThrough` reading IFERROR, IFNA and LET by the permitted
  forms and any other call as on main; the LET permit-list in both directions; `answersAgree` in both directions; the
  issue's table; the permitted forms in the engine (either side of `:`, grouped, inside another call, sheets, a caught
  first cell, LET's argument-count boundary); forms outside them answering main's answers (pinned from origin/main);
  a generated check that a permitted call around a cell, beside `:`, answers as the cell written directly
  (`PASSED_REFERENCE_SEED`).
- `tests/engine/test_passedReferenceReading.ts`: over generated IFERROR, IFNA, LET and IF calls nested a few levels
  deep, `directlyPassed` evaluates only plain references and a LET whose values are all plain references; through a
  counted function at the core, the engine evaluates nests of IFERROR and IFNA beside `:` as often as origin/main at
  every depth tested (a value nest with a chooser fallback, round IFNA, with a reference fallback, through a chooser,
  and behind a plain first cell).
- Differential against origin/main, run from the scratchpad (not kept: half of it is main's code) over seeded
  generated range chains: cores of cells, blank and error cells, other and missing sheets, ranges, one-cell ranges,
  values, errors, groupings, OFFSET, INDEX and a counted function, wrapped a few levels deep in IF, CHOOSE, IFERROR,
  IFNA (both arguments, malformed counts), LET, a range in a first argument and IF spellings; read by SUM, COUNTBLANK,
  ROWS, COLUMNS and COUNT, on either side of `:`, bracketed and inside IF or IFERROR. Every formula with no IFERROR,
  IFNA or LET beside `:` in a permitted form answers exactly as on main and evaluates the counted function as often;
  every formula with one answers as main or as its IF spelling, and never evaluates the counted function more often
  than main. The harness classifies by the text as generated and generates no LET-bound names, unary plus or
  intersections (the normalized forms above). It is not kept, since half of it is main's code; what is kept is
  weaker: `test_passedReferenceReading.ts` checks, over generated calls against a stub, that only plain references
  are evaluated, and pins the core counts of fixed nests to main's.
- Break-verified by reverting each decision on its own (the plain-cell first argument, the error check on each
  argument, the missing-sheet check, LET's plain values, LET's agreement check, the routing in choiceRanges.ts, the
  bracketed-operand decline on either side, deciding it before the rewrites, the name before spaced brackets, the
  handler's catch, the table check and the non-finite check). A
  direct path added to `calledReference` changed no answer in a probe of grouped, spaced, sheet-qualified, chained and
  nested forms, so it is left out and evaluator.ts is main's.
- The gate in CLAUDE.md.
