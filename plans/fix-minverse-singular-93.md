# fix: MINVERSE and friends refuse what numpy refuses (#93)

## Problem

`=MINVERSE({11,11;15,15})` answers a huge inverse and `=MDETERM` a tiny nonzero determinant for an exactly
singular matrix. The engine eliminates with scaled partial pivoting (LibreOffice's rule) on the matrix
equilibrated by powers of two. On this matrix both rows score alike, the first is kept, and the update leaves a
rounding residual as the last pivot. numpy's LAPACK getrf pivots on the larger magnitude and multiplies by
1/pivot, which cancels to an exact 0, so numpy refuses it. MCOND's norm orders are MNORM(A)·MNORM(MINVERSE(A))
and inherit it.

## Excel first

No recorded Excel answer for MINVERSE, MDETERM or MCOND on singular or near-singular input exists in the repo
(tests, generators, fixtures, docs, ChangeLog, issues and PRs searched). The reference is numpy, as for the
other linear-algebra functions.

## Options measured

- Pivot as getrf in the elimination itself, everywhere. Closest values to numpy, but the engine's
  equilibration relies on scaled pivoting being unchanged by row shifts: weighing equilibrated rows back to
  getrf's choice overflows for matrices whose rows are far apart in size, which the equilibration exists to
  serve, and it moves two statistics answers that sit on rounding (a GLM mean on the edge of its range, a
  SURVREG stall point).
- getrf on the equilibrated matrix. Fixes the example but agrees with numpy's verdict on fewer exactly singular
  matrices than today.
- Chosen: keep the elimination and every value it gives, and add numpy's verdict. A pure function follows
  getrf's elimination on the matrix as written (idamax pivot, getf2 multipliers, in the matrix's own
  arithmetic: shifted by powers of two, 1/pivot and sfmin round differently) and reports whether it reaches
  an exact 0 pivot. The worksheet functions that mirror numpy.linalg (MINVERSE, MDETERM, MSOLVE, MPOWER with a
  power below 0, MCOND's norm orders) refuse a matrix when either elimination reaches 0. MCOND judges the
  input once, before its rescaled retry. Where a column the followed elimination is about to pivot in has passed
  the largest number, it stops and decides nothing.

## Scope

- Changed: MINVERSE, MDETERM, MSOLVE, MPOWER (negative power), MCOND (orders other than ±2).
- Unchanged by construction (default rule): every internal caller of `inverse`, `determinant`, `solveSystem`
  and `decompose` (regressions, GLM, mixed models, distances, MEXP's solve).
- Left open: the reverse direction (the engine's own elimination reaches 0 where getrf leaves a residual, so
  MINVERSE is `#NUM!` and MDETERM 0 where numpy answers huge numbers); matrices whose followed getrf overflows.

## Verification

- `src/engine/functions/getrfVerdict.ts` is pure and tested both ways in `tests/engine/test_getrfVerdict.ts`:
  exactly singular with a residual, Hilbert matrices (must invert), zero matrices, 1×1, row exchanges, NaN,
  infinity, overflow, and every case of the fixture from `tests/tools/generate_singular_pivot_reference.py`
  (scipy's getrf and a reference getf2 must agree before a case is written).
- Old and new code run side by side over generated matrices: the default rule answers every input
  identically; the worksheet rule differs only by new refusals, each of which scipy's getrf finds singular.
