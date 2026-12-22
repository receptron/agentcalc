# fix: DERIV.TEXT refuses a parameter named like a function it calls (#236)

## Problem

DERIV.TEXT writes calls (`SIGN`, `COSH`, `LN`, …) without regard to the LAMBDA's parameter names. A parameter spelled
like one of them captures the call when the text is evaluated under the same parameters: `LAMBDA(sign, ABS(sign))`
gives `SIGN(sign)`, which is `#VALUE!`.

## Decision

The issue leaves the choice between writing the function anyway and refusing to the owner. INTEG.TEXT already answers
`#N/A` where a parameter shares a call's name in the body or the answer (`shadowsCall`), so DERIV.TEXT does the same,
keeping the two consistent. Renaming is impossible: a parameter's name is fixed by the LAMBDA.

## Rule

- `shadowsCall` moves to its own pure file and is shared by both functions.
- DERIV.TEXT is `#N/A` where the body calls a parameter's name (every written call is checked, reached or not: where reached, the parameter captures it).
- Each spelling of the derivative (TANH's through `SECH` or `COSH`) is offered only where no parameter captures one of
  its calls; where every spelling within the length limits is captured, the answer is `#N/A`, otherwise as before.

## Verification

- `shadowsCall` both directions in `tests/engine/test_symbolicCallShadow.ts`, with DERIV.TEXT cases.
- Old-vs-new over generated LAMBDAs with parameters spelled like functions: every changed answer is a case where a
  parameter's name is called in the body or the old text, and each changed to `#N/A`.
