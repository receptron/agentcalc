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
  reference. Every other LET passes nothing, as on main, so LET's binding is not repeated in the rewrite. A LET is
  also declined outside its registered argument count (`takesArgumentCount` on LET's definition, nested LETs
  included) and when it may answer anew when evaluated again.
- `passingReader` (answeredReferences.ts) builds the reader from the evaluator context.
- `resolveChoiceRanges` also matches IFERROR, IFNA and LET, and asks `passedThrough`; `calledReference` asks it too.
- The comment on `READ_AS_REFERENCE` (rangeOperandBrackets.ts) is corrected; the list itself is unchanged.
- IFERROR, IFNA and LET decline a call that may answer anew when evaluated again (a draw), so a draw is never read
  once for the check and again for the reference. The first argument of IFERROR and IFNA is checked with a table kept
  whole, so a table first argument is not followed.
- An agreement gate stands in front of every pass IFERROR, IFNA and LET make: the reference is passed only when the
  call, evaluated as it is with its shape kept (a one-cell table stays a table), answers what the reference does, with
  the same shape and the same value in every cell, none an error (`answersAgree`, `src/engine/answersAgree.ts`, pure).
  Otherwise nothing is passed, as on main. This costs one more evaluation of the call and of the reference for each
  pass. IF, IFS, CHOOSE and SWITCH pass as on main, without the gate.
- The LET permit-list also declines a range an end of which has a bound name for its column (`x:x`, which the
  whole-reference bounding has already written `X1:X13` when the rule reads it), and a nested LET when an enclosing
  LET binds the name LET.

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
- A first argument that is itself malformed and caught (`IFERROR(IF(TRUE,1,1,2),C3)`) passes the second argument,
  as the call alone answers on main; Excel would refuse the formula on entry.
- A first argument holding a draw (`IFERROR(IF(RAND()<0.5,B2,C3),D5)`) is not followed and stays `#VALUE!`, as on main.

## Verification

- `tests/engine/test_passedReference.ts`: the rule with an injected reader in both directions, the issue's table, the
  error-first-argument case, LET shadowing and nesting, nesting with IF and CHOOSE, the loop path, non-reference
  results, errors, sheet-qualified chains, and a generated nest of passing calls around a cell compared with the cell
  written directly (`PASSED_REFERENCE_SEED`); the LET permit-list in both directions and LET's argument-count
  boundary; `answersAgree` in both directions; the formulas where the reference passed and the call's own answer
  disagree (a one-cell error table, a LAMBDA with an invalid parameter, a malformed chooser, `x:x`, a local LET). Break-verified by reverting the routing in choiceRanges.ts and evaluator.ts, and each guard, on its own.
- A differential against main's source over a generated sample of range chains (every call kind, blank and filled
  targets, other sheets, a bracketed start): in that sample every changed answer is in a formula holding IFERROR, IFNA
  or LET and matches the formula's IF spelling, and no formula whose IF spelling answered as on main answers otherwise.
  The sample includes one-cell tables and malformed IFs. The claim is the sample's, not a rule: a bracketed chain naming a sheet
  among a LET's arguments keeps its brackets, and an IF wrapping a reference call is not always the reference itself.
- The gate in CLAUDE.md.
