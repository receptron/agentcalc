# fix: a TAKE, DROP or INDEX union member reads as its reference (#574, part)

## Problem

A union whose member is a `TAKE`, `DROP` or `INDEX` call is told apart before that call is read as the reference it
answers, so the union is no union: `=SUM((TAKE(A1:A2,1),A3))` answered 0 and `=AREAS((TAKE(A1:A2,1),A3))` `#VALUE!`
where `=SUM((A1,A3))` answers 9 and `AREAS` 2. `OFFSET` members already resolve, as `resolveReferenceCalls` writes them
as their references first.

## Approach

`src/engine/unionSliceMembers.ts` (pure): after the reference calls are resolved, each grouping bracket (one not opened
by a call) whose comma list holds at least one member call is written as the union of its members' references, when
every member is

- a written reference or a union, kept as written, or
- a `TAKE`, `DROP` or `INDEX` of one written reference that is no union and does not hold the cell's own cell, with
  every position a literal signed whole number, answering one reference.

Otherwise the union stays as written. The reference a member answers comes from the evaluator's `boundReferenceOf`, the
reader `LET` uses for a bound slice; the own-cell check is `reachesOwnCell`. Innermost brackets go first, so a nested
union's members are written before the union holding it is checked.

## Scope

Left as main reads it:

- a calculated or drawn position (`TAKE(A1:A2,1+0*RAND())`): reading it ahead would take its draw;
- a member that is a table (`TAKE({2;5},1)`) or answers an error (`INDEX(A1:A2,3)`, `TAKE(A1:A2,0)`);
- a slice as a range end (`TAKE(A1:A2,1):A3`), the second half of #574.
- a formula where `TAKE`, `DROP` or `INDEX` is written other than as a call, since a `LET` or `LAMBDA` may bind it.

A bracket counts as a grouping unless a name character (any script), `$`, `)` or `]` stands before it. The brackets are
scanned once and again only after a union is written, so a formula of many groups is read in one pass.

## Tests

- `tests/engine/test_unionSliceMembers.ts`: the pure rewrite both ways, and SUM, COUNT, AREAS and nested unions in a
  sheet against the written union; main's answers pinned for the members left as written, and the drawn position's one
  draw.
- `tests/engine/test_calledBlankReaders.ts`: the slice-in-union rows, which pinned main's 0, now compare with the
  written union.
