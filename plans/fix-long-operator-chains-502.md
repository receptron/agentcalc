# fix: a chain of thousands of operators answers its value (#502)

## Goal

A formula as long as Excel accepts can chain thousands of operators (`1^1^…`, `1&1&…`, `1+1+…`). Such chains
overflowed the stack (`#ERROR!`): `arithmeticOrder.ts` read a chain by recursion, a `^` chain is written as power
calls nested one in the next (`__pow(__pow(a)(b))(c)`), and a `&` chain as joins nested one in the next, which
JavaScript's parser cannot nest that deep.

## Changes

- `arithmeticOrder.ts`: `chain` reads its operands in a loop, and `signed` a run of signs; power calls opened one inside the next are counted and
  closed in a loop, innermost first (`openedPowerCalls`, `closedPowerCall`), so neither grows the stack per operand.
- `validatedExpression.ts`: `evalValidatedExpression` answers an expression `arithmeticOutcome` reads by that outcome
  without running JavaScript, which was already the answer it gave whenever JavaScript ran (the JavaScript value was
  replaced by the outcome); `evaluateConcat` runs the operands of a top-level join one at a time and joins their
  texts in order, each join cut to the cap, as the nested join did.
- `concatPrecedence.ts`: `joinedOperands`, the operands `concatToSum` joins at the top level; the group walks skip an
  expression without a `&`, which they leave unchanged, so a power chain beside a `&` is not descended group by group.
- Every operand of a split join is parsed before any runs, so a join that does not parse is `#ERROR!` before an
  operand's own error, as the single join was.

## Behaviour that changes

A number with leading zeros before a decimal point or exponent (`01.5`, `01E2`) was a JavaScript syntax error
(`#ERROR!`). `arithmeticOutcome` reads it as its value, as Excel does, and its answer is now taken without the parse, so
`=01.5+1` is 2.5, `=01.5=1.5` TRUE and `=01.5&2` "1.52".

- `tests/engine/test_longOperatorChains.ts`.

## Verification

The old `arithmeticOutcome`, `evalValidatedExpression` and `evaluateConcat` were run beside the new ones over generated
expressions (numbers, signs, brackets, spaces, power calls nested and in chains, malformed ones) and joins (text,
numbers, logicals, arithmetic operands, errors, groups, comparisons, the text cap with a surrogate pair at the cut):
no difference.

## Left out

- Brackets nested thousands deep (`((((…1+1)…)`, `1+(1+(…))`) still answer `#ERROR!`; Excel refuses such a formula.
- `evaluateConcat` given a bracketed `&` chain (`(1&1&…)`) directly still builds one nested join; a workbook formula
  of that shape answers, because the evaluator works out the bracket first.
