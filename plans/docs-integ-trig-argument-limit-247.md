# docs: INTEG.TEXT's product-to-sum can pass the circular argument limit (#247)

## Problem

SIN(a)·COS(b) is written through SIN(a ± b) (and powers through multiple angles). The engine's SIN and COS answer
`#NUM!` past a fixed argument limit (`CIRCULAR_ARGUMENT_LIMIT` in trigonometry-math.ts), so a ± b can pass it where a
and b do not: the text is `#NUM!` at a point where the body has a value.

## Decision (Codex consult)

Document it as a limit. No slope bound prevents it for every x: even `SIN(x)*COS(x)` doubles its angle, so at a large x
the text fails where the body does not. Declining by slope would drop ordinary formulas without closing the case. The
existing rejection of a constant angle that is always past the limit stays.

## Verification

The docs' example reproduced on main (`formulaValue`).
