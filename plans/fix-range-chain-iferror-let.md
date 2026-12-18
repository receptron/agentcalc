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
  table first argument (decided element by element) or a malformed call; LET its calculation with its names written
  in, injected. `passedThrough` follows the rule through every call reached.
- `passingReader` (answeredReferences.ts) builds the reader from the evaluator context: LET is written in by
  `letWrittenInPlace`, as LET binds a reference, and only when the LET answers alike each time it is evaluated.
- `resolveChoiceRanges` also matches IFERROR, IFNA and LET, and asks `passedThrough`; `calledReference` asks it too.
- The comment on `READ_AS_REFERENCE` (rangeOperandBrackets.ts) is corrected; the list itself is unchanged.
- IFERROR and IFNA decline a first argument that may answer anew when evaluated again (a draw), as LET does, so a
  draw is never read once for the error check and again for the reference. Their first argument is checked with a
  table kept whole on both readers, so a table first argument is not followed.

## Left open

- OFFSET or INDIRECT reached through a choice beside `:` (`=SUM(B2:CHOOSE(1,OFFSET(A11,0,0),B1))`,
  `=SUM(B2:IF(TRUE,INDIRECT("A11"),B1))`, and the same through IFERROR or IFNA) is not followed where the chain is
  rewritten ahead of evaluation; a blank cell reached that way is still read as a time, and a filled one is `#VALUE!`
  under SUM, as on main. Separate root cause: the issue comment's second symptom. Hence "Part of #277".
- A LET binding an IFERROR or IFNA binds its value rather than its reference, and a LET binding an error or a volatile
  value is not written in, wherever the LET is read (`ROW(LET(x,IFNA(B2,1),x))` is `#VALUE!` on main).
- The bracket list in rangeOperandBrackets.ts is unchanged, so the cross-sheet bracketed chain
  `=SUM((B2):IFNA(A11,Sheet2!A1))` stays `#VALUE!`. Other bracketed chains do change with the fix
  (`=SUM((A1):IFERROR(B2,1))` answers as its IF spelling).
- A first argument holding a draw (`IFERROR(IF(RAND()<0.5,B2,C3),D5)`) is not followed and stays `#VALUE!`, as on main.

## Verification

- `tests/engine/test_passedReference.ts`: the rule with an injected reader in both directions, the issue's table, the
  error-first-argument case, LET shadowing and nesting, nesting with IF and CHOOSE, the loop path, non-reference
  results, errors, sheet-qualified chains, and a generated nest of passing calls around a cell compared with the cell
  written directly (`PASSED_REFERENCE_SEED`). Break-verified by reverting the routing in choiceRanges.ts and
  evaluator.ts, each on its own.
- A differential against main's source over generated range chains of every call kind, blank and filled targets, and
  other sheets: every changed answer is in a formula holding IFERROR, IFNA or LET, and each matches the formula's IF
  spelling except where that spelling reaches OFFSET or INDIRECT through a choice (the open item above).
- The gate in CLAUDE.md.
