# fix: an answer must not depend on redundant brackets (#265)

## Problem

On a cell that refers to itself, `=(1/0)-B2` answered #DIV/0! where `=1/0-B2` answered #REF!, and the issue reports
#SPILL! for `=(1/0)-A2:B3` where `=1/0-A2:B3` answered #REF!. The evaluator works out top-level bracket groups before
it substitutes references, and a group that failed threw at once, so the rest of the formula was never read. A read
is what finds a circular reference, so the brackets hid the loop. The plugin's round-trip sweep found more pairs that
differ only in redundant brackets (#265's later comments).

## Decision (settled with Codex consults, posted on #265 and #445)

Brackets that change nothing are dropped from a cell formula before it is read, so both spellings evaluate the same
text and answer alike by construction: loops, spills, missing sheets, error precedence and iteration included.

The first approach kept the brackets and, on a failed group, read the rest of the formula for its reads only. Five
review rounds each found another read it made differently from the bare spelling (comparison blank checks, a throwing
read inside another group, a missing sheet as a lone comparison side, nested comparisons), and a generated harness of
left-associative chains found nested groups reading past a missing sheet the whole formula would stop at: group-first
evaluation cannot know what lies to the right of an inner group. The second consult chose normalization instead.

A pair is dropped only where the same operator tree survives without it (`redundantBrackets.ts`):

- around one literal or call, beside an operator: `(NA())-B2`;
- around operators that bind at least as tightly as the operator on its right and more tightly than the one on its
  left (Excel's binary operators group left to right): `(a-b)-c`, `(a/b)*c`, `(2^3)^2`, `(a=b)=c`, `(a+b)&c`;
- a pair doubled inside another grouping pair: `((a+b))` is `(a+b)`.

Everything else stays: a pair with no operator beside it (around a whole formula Excel does not snap a cancellation,
`=(0.5-0.4-0.1)`, so that pair is not redundant; a pair around a whole argument is kept too, not having been checked against Excel), a call's or LAMBDA
invocation's brackets, a pair beside a sign, percent, spill, range operator or whitespace, one holding a separator or
whitespace (a line break or tab included: `1+(1\n=2*3)` keeps its pair; `=(1/0) - A1` therefore still answers the
group's error, unlike `=1/0 - A1`), one opening with a sign after an operator, a reference or range alone (`(A1)`, which the range-operand rewrite
handles), anything inside an array literal, and text whose brackets visibly do not pair (array literals are assumed
already validated by the syntax check). Whitespace counts at the pair's
own top level, not inside a call it holds. A formula holding an unresolved `[` (a column reference, whose text the syntax
check masks), a number run into a name (`1E-(B1*4)`, whose exponent is whatever operand follows) nested braces, or more
than 100 operators keeps every pair (flattening a long grouped chain would overrun the evaluator's recursion, so such
formulas keep main's behaviour, bracket-dependent answers included), and so does one whose dropped brackets would join their neighbours into another token
(`1E-(3*4)` would read as the number `1E-3`).

## Implementation

- `src/engine/redundantBrackets.ts` (pure): `withRedundantBracketsDropped(text, tokens)`, one pass over the bracket
  pairs innermost first; a dropped pair's binding counts toward the pair around it.
- `readAsExcel` (calculator.ts): applied right after `operatorsAndSeparatorsInPlace`, before the range-operand
  rewrite; retokenized only when it changed the text.
- The evaluator is unchanged from main.

## Verification

- `tests/engine/test_redundantBracketsDropped.ts`: dropped and kept pairs both ways, malformed text, and a generated
  check over random operator trees: the minimal spelling is left alone, a spelling with random redundant pairs reads as
  the minimal one, and the rewrite is idempotent (REDUNDANT_BRACKETS_SEED).
- `tests/engine/test_redundantBrackets.ts`: workbooks answering alike in both spellings: the issue's rows, loops
  through another cell and a range, competing spills, missing sheets (beside, inside another group, nested
  comparisons, an arithmetic comparison side), one iteration pass and iteration on, and a generated check of a failing
  lead before an operator binding no more tightly.
- The existing suites, among them the root-cancellation goldens (`=(0.5-0.4-0.1)`) and the generated caret and unary
  minus suites, which caught a wrapper and a signed group dropped by an early version.

## Left open

- The plugin rows on #265 that involve range binding (`ROWS(($A2):CHOOSE(...))`, the sheet-qualified `IF(...)` row)
  are not claimed here; `(FALSE-'My Sheet'!C5)-F5:F6` now reads as `FALSE-'My Sheet'!C5-F5:F6`.
- `(Absent!A1):B2` against `Absent!A1:B2` (#VALUE! against #REF!) is range binding, left to the range-chain rewrite.
- Formulas that do not pass through a cell (named formulas, direct evaluator entry points) are not normalized.
