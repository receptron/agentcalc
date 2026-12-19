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

- New pure rule, `src/engine/passedReference.ts`: which calls pass a reference through, and which argument.
  IF, IFS, CHOOSE and SWITCH pass the argument they choose (`chosenArgument`, now exported from unionCalls.ts);
  IFERROR and IFNA their first argument unless its value is the error caught, then their second, and nothing for a
  table first argument (decided element by element) or a malformed call. `passedThrough` follows the rule through
  every call reached.
- LET passes a reference only by a permit-list read from its text (`src/engine/plainLetReference.ts`): its
  calculation, after names bound to names are followed (nested LETs and shadowing included), is a bound name whose
  value is a plain reference (a cell or range, perhaps on a sheet; no call, operator or bracket), or is itself a plain
  reference. For every other LET the reference rewrite is declined, so LET's binding is not repeated in the rewrite;
  the LET is still evaluated as it is. A LET is also declined outside its registered argument count
  (`takesArgumentCount` on LET's definition, nested LETs included).
- `passingReader` (answeredReferences.ts) builds the reader from the evaluator context.
- `resolveChoiceRanges` also matches IFERROR, IFNA and LET, and asks `passedThrough`; `calledReference` asks it too.
- The comment on `READ_AS_REFERENCE` (rangeOperandBrackets.ts) is corrected; the list itself is unchanged.
- IFERROR, IFNA and LET are first read from their text, before anything in them is evaluated
  (`mayBeFollowed`, `src/engine/followableText.ts`, pure): every function called is a registered built-in that answers
  alike each time and takes no function (no LAMBDA, MAP, REDUCE, SCAN, BYROW, BYCOL, MAKEARRAY), and every bare word
  is a cell, a column beside `:`, a logical value, a sheet name or a name an enclosing LET binds. A draw, a function
  handed by name (`MAP(1,10,RANDBETWEEN)`), a parameter, a workbook name or a user's function makes the call pass
  nothing, with nothing evaluated, so no draw is read for the rewrite. This replaces `evaluatesAlike` for these calls,
  which reads only names written before `(`. The built-ins counted as answering anew (`answersAnew`,
  answersAlike.ts) include every function that draws from the cell's random stream: RAND, RANDBETWEEN, RANDARRAY,
  and SAMPLE, LHS and RANDOM.DRAW, which draw their seed from it when it is left out (counted whatever the seed, as
  the text cannot tell). The other read-ahead sites that ask `evaluatesAlike` keep main's list: counting the three
  there declines their read ahead, which reads a range end as RAND's is read (`COUNTBLANK(A1:SUM(SAMPLE(A1:A9,1)))`
  would turn from `#VALUE!` to 0, as `COUNTBLANK(A1:RAND())` is 0 on main), so that is left for its own change.
- IFERROR and IFNA evaluate their first argument with its shape kept (a one-cell table stays a table): a table is
  not followed; an uncaught first argument is passed, and a caught error is followed to the second argument when the
  first may not answer a table (`answersTable`, as a one-cell table of an error evaluates to that error). The argument
  passed must hold no error, unless it is a reference or a well-formed chooser reaching one: such an argument is
  passed even when its cells hold an error, as the IF spelling passes it (`=ROWS(A1:IFNA(F8,D5))` with `=1/0` in F8
  is 8, as `=ROWS(A1:IF(ISNA(F8),D5,F8))` is). An omitted argument is 0, as the call's handler reads it
  (`answerArgumentWhole`). The call answers the argument it passes, so that value is its agreement check: one reading
  of the chain needs no separate evaluation of the whole call to check it. The formula's own evaluation still
  evaluates the call afterwards, and a rewrite the evaluation tries again reads afresh; what bounds that is the
  decline below, made before anything is evaluated.
- A chooser argument that reaches a reference is read as that reference, which it answers, so its deciding arguments
  are read once, by the chain. A chooser written with an argument count its function refuses (`IF(TRUE,B2,1,2)`, an
  IFS with an odd count; `accepts`, chosenReading.ts) answers its error, not the reference, so it is not read so.
- Before either argument is evaluated, IFERROR and IFNA are read from their text (`suppliesReference`,
  `src/engine/suppliesReference.ts`, pure): a reference, a call that may name one (`mayNameReference`, the list the
  range arguments already use), an IFERROR or IFNA either argument of which can, or a LET with a plain reference.
  The call passes nothing, with nothing evaluated, when its second argument cannot supply a reference and what its
  first reaches (choosers decided, nothing evaluated whole) cannot either. So a value nest such as
  `SUM(A1:IFERROR(SUM(A1:IFERROR(B2,0)),0))` evaluates its core as often at any depth as on main.
- What a passing call reaches is remembered per chain (`reachOf`), and the chain's own walk goes through that memo, so
  each level of a direct nest is followed once rather than once for every level above it.
- One door to evaluation (`readingOnce`): every evaluation `passedThrough` causes goes through one memo per chain,
  keyed by the text and the kind of reading (one value, shape kept, an IFERROR or IFNA read from its arguments), and
  no other code in passedReference.ts touches the injected evaluators. Within one chain each text that answers alike
  each time (as `mayBeFollowed` reads it) is evaluated at most once per kind of reading; an IFERROR or IFNA met as an
  argument is read from its own arguments' reads, and one that decides element by element (its first a table, or a
  caught first that may be one) is marked so rather than evaluated, as it passes nothing and neither does a call it
  is the first argument of. A chooser that reads such a call as its condition evaluates it whole, once.
- LET's plain reference passes only behind an agreement gate: the LET, evaluated as it is with its shape kept,
  answers what the reference does, with the same shape and the same value in every cell, none an error
  (`answersAgree`, `src/engine/answersAgree.ts`, pure), both evaluations through the memo.
- Past an IFERROR, IFNA or LET, a chooser reached decides only on a single value (its condition evaluated with its
  shape kept), so an array condition (`IF({TRUE},B2:C3,0)`, which answers a table, not a reference) passes nothing;
  a passing call reached that decides nothing, at any depth below the crossing, makes the whole chain pass nothing,
  so no level hands a rejected call back to be read again by the ordinary reader. IF, IFS, CHOOSE and SWITCH that
  cross no IFERROR, IFNA or LET pass as on main.
- The LET permit-list also declines a range an end of which is a bound name (`x:x`), or, when the range starts on the
  first row, has a bound name for its column (`X1:X13`, which the whole-column bounding writes for `x:x` before the
  rule reads it), and a nested LET when an enclosing LET binds the name LET. An ordinary range such as `B2:C3` with
  `b` bound passes.

## Left open

- OFFSET or INDIRECT reached through a choice beside `:` (`=SUM(B2:CHOOSE(1,OFFSET(A11,0,0),B1))`,
  `=SUM(B2:IF(TRUE,INDIRECT("A11"),B1))`, and the same through IFERROR or IFNA) is not followed where the chain is
  rewritten ahead of evaluation; a blank cell reached that way is still read as a time, and a filled one is `#VALUE!`
  under SUM, as on main. Separate root cause: the issue comment's second symptom. Hence "Part of #277".
- The LET permit-list deliberately declines LETs Excel would follow: a calculation that is IF, CHOOSE, OFFSET or any
  other call over bound names (`=SUM(A1:LET(x,,IF(ISBLANK(x),B2,C3)))`, `=ROWS(A1:LET(x,1,OFFSET(C3,0,0)))`), and a
  name bound to a call answering a reference (`=SUM(A1:LET(x,XLOOKUP(1,A1,B2),x))`, `=SUM(A1:LET(x,CHOOSE(2,B1,B2),x))`).
  These keep main's `#VALUE!`. Following them would need LET's own binding (held values, an empty value, grouping).
- A LET binding an IFERROR or IFNA binds its value rather than its reference wherever the LET is read
  (`ROW(LET(x,IFNA(B2,1),x))` is `#VALUE!` on main).
- The bracket list in rangeOperandBrackets.ts is unchanged, so the cross-sheet bracketed chain
  `=SUM((B2):IFNA(A11,Sheet2!A1))` stays `#VALUE!`. Other bracketed chains do change with the fix
  (`=SUM((A1):IFERROR(B2,1))` answers as its IF spelling).
- A LET whose bindings nest a malformed IF (`COUNT(B2:LET(x,LET(x,IF(TRUE,B12,1,2),x),y,x,y))`) is declined beside `:`
  and answers as a range that is no reference does, where main read the binding there and answered its error. Excel
  refuses such a formula on entry.
- A caught first argument that may answer a table by its text is not followed, even when the branch taken is a
  single value: `=SUM(A1:IFNA(IF(TRUE,NA(),B1:B3),B2))` stays `#VALUE!`, as on main, while the same with `B1` on the
  branch not taken answers 26. Telling the branch taken would need the chooser's decision inside the error check.
- A first argument that is itself malformed and caught (`IFERROR(IF(TRUE,1,1,2),C3)`) passes the second argument,
  as the call alone answers on main; Excel would refuse the formula on entry.
- A call holding a draw or a function handed by name (`IFERROR(IF(RAND()<0.5,B2,C3),D5)`,
  `IFERROR(IF(SUM(MAP(1,10,RANDBETWEEN))<5,B2,C3),D5)`) is not followed and stays `#VALUE!`, as on main. Main read a
  LET holding a draw once more than it is evaluated, which shifted later draws in the formula; the LET is now read
  only as it is evaluated, so a draw after it in the formula comes one earlier than on main.
- A one-cell range written directly as the first argument is a reference, not a table (`isSoleReference` in
  `answersTable`), so IFERROR and IFNA pass it, or, its error caught, their second argument: `=ROWS(A1:IFERROR(B2:B2,D5))` is 2 and, with `=NA()` in E8,
  `=ROWS(A1:IFNA(E8:E8,D5))` is 5, both `#VALUE!` on main. A one-cell table of an error (`SORT(E8:E8)`) is not
  followed and stays `#VALUE!`. The exception is the direct argument's only: with `=1/0` in F8,
  `=ROWS(A1:IFERROR(IFNA(F8:F8,D5),D5))` stays `#VALUE!`, as the outer call's table check reads the IFNA holding the
  range, while `=ROWS(A1:IFERROR(IFNA(F8,D5),D5))` is 5.
- A nest whose fallback is a reference (`SUM(A1:IFERROR(SUM(A1:IFERROR(B2,B2)),B2))` and deeper) still evaluates
  its core a number of times that doubles with each level: deciding the catch needs the first argument's value, which
  the formula's own evaluation evaluates again. Its IF spelling (`IF(ISERROR(x),B2,x)`) evaluates the core more often
  at every depth on main and on this branch, and the test holds the written nest to no more than its spelling.
  Bounding it below that would need the evaluation to reuse the chain's reading.
- An IFERROR or IFNA whose first argument is an IFERROR or IFNA deciding element by element passes nothing, without
  that call's value being read; were that value an error caught by the outer call while the inner text may not
  answer a table, the outer call would have passed its second argument. Both keep main's `#VALUE!`.
- A range starting on row 1 with a bound name for a column (`LET(b,1,B1:B9)`) is declined with the bounded whole
  columns it cannot be told from.

## Verification

- `tests/engine/test_passedReference.ts`: the rule with an injected reader in both directions, the issue's table, the
  error-first-argument case, LET shadowing and nesting, nesting with IF and CHOOSE, the loop path, non-reference
  results, errors, sheet-qualified chains, and a generated nest of passing calls around a cell compared with the cell
  written directly (`PASSED_REFERENCE_SEED`); the LET permit-list in both directions and LET's argument-count
  boundary; `answersAgree` in both directions; the formulas where the reference passed and the call's own answer
  disagree (a one-cell error table, a LAMBDA with an invalid parameter, a malformed chooser, `x:x`, a local LET);
  `mayBeFollowed` in both directions; a reader that fails on any evaluation, showing a volatile call is declined
  before anything is evaluated; the draw a volatile call beside `:` reads matching the draw it reads on its own; a
  count (`tests/engine/test_passedReferenceReading.ts` from here to the one-cell range boundary) of evaluations
  through a nest of IFERRORs, each resolving the range inside its first argument, and through
  IFERRORs and IFNAs nested directly round a table, a one-cell error and a value, that grows by a fixed count per
  level, whole-call evaluations included, the value at the core evaluated once, each level of a direct nest checked a
  fixed number of times; a source check that the injected
  evaluators are read only inside the memo; a generated comparison of IFERROR and IFNA read from their arguments
  (omitted, blank, error, text and nested arguments, and malformed arities) with the engine's own evaluation of the
  call; an omitted argument a chooser decides on; the one-cell range boundary;
  `tests/engine/test_suppliesReference.ts`: `suppliesReference` in both directions and against the calls the range
  operator follows; a real-engine count, through a counted function at the core, of evaluations through nests of
  IFERROR and IFNA (value nests, a reference decoy, a chooser passing the nest, a nest in a chooser's condition)
  at depths up to 16, bounded at every depth; a reference fallback held to its IF spelling's count and answer; a
  reference passed with an error in its cells; a malformed chooser not read through; the direct one-cell boundary; every function registered beside a read of the
  cell's random stream has a probe, and counts as answering anew exactly when evaluating it shifts the next draw;
  a rejected array chooser below a scalar one, at two depths and on both readers; an array condition reached through IFERROR or IFNA; `B2:C3` with `b` bound.
  Break-verified by reverting the routing in choiceRanges.ts and evaluator.ts, and each guard, on its own.
- A differential against main's source over a generated sample of range chains (every call kind, blank and filled
  targets, other sheets, a bracketed start, array conditions, one-cell tables, deep nests through a range in a
  first argument): run without draws, in that sample every changed answer is in a formula holding IFERROR, IFNA
  or LET and matches the formula's IF spelling, and no formula whose IF spelling answered as on main answers otherwise,
  with the exceptions below.
  The exceptions in the sample are a LET binding a malformed IF and a bracketed chain naming a sheet, both under Left
  open, and formulas holding an IFERROR written with one or three arguments, which Excel refuses on entry. Every
  answer that changed with the one door either matches the IF spelling or is main's again. Run with draws and functions handed by name, the answers that change besides those are draws read after a
  LET in the formula, one earlier than on main. The claim is the sample's, not a rule: a bracketed chain naming a sheet
  among a LET's arguments keeps its brackets, and an IF wrapping a reference call is not always the reference itself.
- The gate in CLAUDE.md.
