# fix: a chain of thousands of operators answers its value (#502)

## Goal

A formula as long as Excel accepts can chain thousands of operators (`1^1^…`, `1&1&…`, `1+1+…`). Such chains
overflowed the stack (`#ERROR!`): `arithmeticOrder.ts` read a chain by recursion, a `^` chain is written as power
calls nested one in the next (`__pow(__pow(a)(b))(c)`), and a `&` chain as joins nested one in the next, which
JavaScript's parser cannot nest that deep.

## Changes

- `arithmeticOrder.ts`: `chain` reads its operands in a loop; power calls opened one inside the next are counted and
  closed in a loop, innermost first (`openedPowerCalls`, `closedPowerCall`), so neither grows the stack per operand.
- `validatedExpression.ts`: `evalValidatedExpression` answers an expression `arithmeticOutcome` reads by that outcome
  without running JavaScript, which was already the answer it gave whenever JavaScript ran (the JavaScript value was
  replaced by the outcome); `evaluateConcat` runs the operands of a top-level join one at a time and joins their
  texts in order, each join cut to the cap, as the nested join did.
- `concatPrecedence.ts`: `joinedOperands`, the operands `concatToSum` joins at the top level.
- `tests/engine/test_longOperatorChains.ts`.

## Verification

The old `arithmeticOutcome`, `evalValidatedExpression` and `evaluateConcat` were run beside the new ones over generated
expressions (numbers, signs, brackets, spaces, power calls nested and in chains, malformed ones) and joins (text,
numbers, logicals, arithmetic operands, errors, groups, comparisons, the text cap with a surrogate pair at the cut):
no difference.

## Left out

- Brackets nested thousands deep (`((((…1+1)…)`, `1+(1+(…))`) still answer `#ERROR!`; Excel refuses such a formula.
- A `&` chain inside brackets (`=(1&1&…)`) is still one nested join.
