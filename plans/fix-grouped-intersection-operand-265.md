# fix: a bracketed intersection is an intersection operand (part of #265)

## Finding

`withIntersectionsWritten` writes a chain of spaced written references as their overlap, and reads a reference in
brackets that only group as the reference. A bracketed chain (`(A1 A1:B2) A1`) was written as its overlap inside the
brackets (`(A1) A1`), but the enclosing chain had already been judged on the text before that rewrite, so it stayed as
written and the evaluator answered #ERROR!.

## Fix (design from the Codex triage consult on #265, reshaped by Codex round 1 on #834)

One pass over the tokens as written, bracket pairs inner first. A pair that only groups around one operand, or around one
chain of operands that all write areas, is an operand of the chain around it, standing for that operand, or for the
inner chain's overlap or first error. A chain is intersected left to right and its first error answers
(`(A1 A1) B1 Sheet2!A1` is `#NULL!`, not the `#REF!` of a suffix read on its own). Which brackets only group is decided
once, on the formula as written, so a spaced call's bracket stays a call after the chain before it is written
(`A1 A1:LOG10 (A1)` stays `A1 (A1)`). Each token is read once at its own depth, so deep nesting costs time close to the
formula's length and no stack.

Kept from the single pass: a chain with a run writing no area is left whole; a chain with a grouped operand is left
inside square brackets, after a workbook's `]` and before a `[` (bare chains there are written as on main, `T[A1 A1]`
included); where a chain with a grouped operand is left, its bare runs between the groups are written as chains.

## Left open on #265

A grouped 3-D span as an intersection operand (#NAME? vs #VALUE!), qualified range endpoints after a resolved call, and
chosen-branch chain classification: separate PRs.
