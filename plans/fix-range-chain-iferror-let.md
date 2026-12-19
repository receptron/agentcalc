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
    bracket). The cell is passed when its value is no error. When its value is the error the call catches, the second
    argument is passed if it is a plain cell or range whose cells hold no error. Otherwise nothing is passed.
  - LET whose bound values and calculation are plain references or names bound to them
    (`src/engine/plainLetReference.ts`, pure), within LET's registered argument count, with no end of a range read as
    a bound name (`x:x`, or `X1:X13`, which the whole-column bounding writes for `x:x`), passed when the LET answers
    what the reference does (`answersAgree`, `src/engine/answersAgree.ts`): same shape, same value in every cell, none
    an error.
  - Neither, when an argument is a reference to a sheet the workbook does not have (`namesMissingSheet`): beside `:`
    main answers `#REF!` for it.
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
  than main. Its generator and property are what `test_passedReferenceReading.ts` keeps.
- Break-verified by reverting each decision on its own (the plain-cell first argument, the error check on each
  argument, the missing-sheet check, LET's plain values, LET's agreement check, the routing in choiceRanges.ts). A
  direct path added to `calledReference` changed no answer in a probe of grouped, spaced, sheet-qualified, chained and
  nested forms, so it is left out and evaluator.ts is main's.
- The gate in CLAUDE.md.
