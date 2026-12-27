# fix: a bracketed intersection is an intersection operand (part of #265)

## Finding

`withIntersectionsWritten` writes a chain of spaced written references as their overlap, and reads a reference in
brackets that only group as the reference. A bracketed chain (`(A1 A1:B2) A1`) was written as its overlap inside the
brackets (`(A1) A1`), but the enclosing chain had already been judged on the text before that rewrite, so it stayed as
written and the evaluator answered #ERROR!.

## Fix (design from the Codex triage consult on #265)

The pass is repeated until it changes nothing. Each pass that changes the text writes a chain of two or more operands as
one, so it ends; a loop, not recursion, so deep nesting cannot exhaust the stack. All existing exclusions (calls before a
spaced bracket, square brackets, tighter-binding operators) are the single pass's and hold at every pass.

## Checked

- Generated chains of up to five areas on one sheet with consecutive runs grouped, nested, against the cells counted
  directly (the new generated test; it fails on the old code), and separately against an oracle over several seeds.
- `SUM((A1 B1) C1)` stays #NULL!.

## Left open on #265

A grouped 3-D span as an intersection operand (#NAME? vs #VALUE!), qualified range endpoints after a resolved call, and
chosen-branch chain classification: separate PRs.
