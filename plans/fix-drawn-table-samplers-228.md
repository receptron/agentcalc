# fix: an unseeded sampler's table is a drawn table (Part of #228)

## Problem

A call whose range place holds a drawn table and a later range place an error reads the table first, as the same
table bound by `LET` is (#694). `isDrawnTable` refused every `SAMPLE`, `LHS` and `RANDOM.DRAW` call, so a table drawn by
an unseeded sampler was left to the call and the later error answered: `SUMIF(SAMPLE({1;2;3},4),1,#REF!)` was #REF!
where the bound form is #NUM!, `XLOOKUP(1,IF(FALSE,LHS(1,3),SEQUENCE(-1)),#REF!)` #REF! where it is #VALUE!.

## Decision (PR 2 of the Codex triage consult on #228)

Stated as what is permitted: a sampler call is admitted in a drawn table only where it draws from the cell's stream
unseeded, as `callAnswersAnew` (answersAlike.ts) tells it: a whole built-in name with its `(` right after it, its seed
place absent or written empty, in no call refused for its argument count, bound by no LET or LAMBDA. A text holding any
other sampler call is refused as before. A text drawing only through such samplers counts as drawing, since
`callsDrawing` names only the RAND functions. Every other condition of `isDrawnTable` is unchanged (no reference, no
error literal, no catcher, no reference function, no function handed by name, root call only, draws only at range
places).

Left elsewhere, as the consult says: samplers over cells or ranges (#698), later errors that depend on draws (#690),
OFFSET/ANCHORARRAY and drawing keys or criteria (#704), handed samplers (#718).

## Verification

- `tests/engine/test_drawnTableErrorFirst.ts`: unseeded sampler tables before a later #REF! under SUMIF and XLOOKUP
  equal the LET-bound form in answer, RAND draws and stream draws (counted by wrapping the samplers' handlers); a sampler
  after an earlier table's error is not read; seeded and LET-bound samplers left to the call; `isDrawnTable` over
  admitted and refused sampler forms. On main's rule these turn red.
- Generated SUMIF/XLOOKUP/SUMIFS over nested tables of RANDARRAY, seeded and unseeded samplers, choices, catchers,
  arithmetic and LET, with several later errors, main against the branch: every changed single-table row equals the
  LET-bound form in answer and both draw counts; every changed two-table SUMIFS row equals its bound form's answer.
