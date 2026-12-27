# fix: a TAKE, DROP or INDEX union member reads as its reference (#574, part)

## Problem

A union whose member is a `TAKE`, `DROP` or `INDEX` call is told apart before that call is read as the reference it
answers, so the union is no union: `=SUM((TAKE(A1:A2,1),A3))` answered 0 and `=AREAS((TAKE(A1:A2,1),A3))` `#VALUE!`
where `=SUM((A1,A3))` answers 9 and `AREAS` 2. `OFFSET` members already resolve, as `resolveReferenceCalls` writes them
as their references first.

## Approach

`src/engine/unionSliceMembers.ts` (pure): each grouping bracket (one not opened
by a call) whose comma list holds at least one member call is written as the union of its members' references, when
every member is

- a written reference or a union, kept as written, or
- a `TAKE`, `DROP` or `INDEX` of one written reference, bracketed or not (a `TAKE` or `DROP` of a bracketed reference
  answers no reference, so it reads as before), that is no union and does not hold the cell's own cell, with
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
- a union with a member, in that same group, that OFFSET or INDIRECT resolves (`(TAKE(A1:A2,1),OFFSET(A3,0,0))`,
  `TAKE(OFFSET(…),1)`) under an OFFSET that takes it: the outer OFFSET takes the union before that member is a written
  reference;
- a formula text nested deeper than Excel allows (`MAX_BRACKET_DEPTH`) in the pass that reads it, so the members'
  reading stays bounded. A part of it the evaluator reads again on its own is a text of its own, and may be written.

`evaluateNamed` writes the unions before anything reads the formula, and restarts on the written text when it differs;
where that text was the cell's root it becomes the root, so every reading that
looks back at the cell's formula (whole-call gates, held decisions, choice ranges, INDEX range ends) reads it as a
hand-written union. A drawn INDEX left for its scope looks back through the root text the evaluator noted
(`ownFormulaRead.ts`, keyed by the coordinates object of that one calculation of the cell, noted without restarting),
for every root it reads, not only a rewritten one: the stored formula would still hold the member
calls, and its raw spelling (`A3 : A4`) would not match the normalised call, so a spaced range drew twice.

A bracket counts as a grouping unless a name character (any script), `$`, `)` or `]` stands before it. The brackets are
found once, with each group's parent and whether it holds a comma of its own; each member call walks out through the
groups wrapping it alone to the union it is a piece of, so only those groups are parsed. A union written in place moves
only the closes of the groups holding it, found by halving the running growth of the unions written so far. Once the
reference calls are resolved (`withReferenceCallsResolved`, unionMemberReading.ts), the unions are written again only
where resolution changed the text.

The members are read before the formula, so a union in a branch the formula does not take is read too. An `INDEX`
picking a whole line by a `0` position now counts its corners (`resolveIndexSpan`, formulaRefs.ts) rather than listing
every row, as main's reference reading also did.

## Tests

- `tests/engine/test_unionSliceMembers.ts`: the pure rewrite both ways, and SUM, COUNT, AREAS and nested unions in a
  sheet against the written union; main's answers pinned for the members left as written, and the drawn position's one
  draw.
- `tests/engine/test_indexSpan.ts`: `resolveIndexSpan` against `resolveIndexArea`'s first and last row and column
  over generated ranges and positions (seeded), and a whole column picked by `0`.
- `tests/engine/test_calledBlankReaders.ts`: the slice-in-union rows, which pinned main's 0, now compare with the
  written union.
