# Fix: LINPROG and MILP accept a point that misses a row far from 1 (#111)

## Problem

The simplex behind LINPROG and MILP (`simplex-math.ts`) accepts phase one's point when the total infeasibility is within
`1e-9 × max(1, largest |rhs| of any row)`. One large right side, such as a box of 1E10, lets every other row miss by up
to that share of it: `=LINPROG(0,,,{1;1},{0;1},{0,1E10})` answers x = 0 for x = 0 and x = 1 at once. MILP's rows go
through the same simplex, so `=MILP(0,,,{1;1},{0;1},{0,1E10},1)` does too.

The issue also covers the other direction (a feasible program called infeasible, `=LINPROG(0,,,1E-10,1E-8)`), tiny
objectives that never enter (`=LINPROG(-1E-12,,,,,{0,1})`) and pruning by an absolute margin. Those need the simplex to
reach a different answer than it does now, and every way tried here (rescaling the program, changing the pivot rules,
a second solve whose answer replaces the first) turned some answer main gets right into a wrong one. They are parked.

## Change

- `stated-program-math.ts` (pure): whether a point meets the program as the user stated it, each row in its own terms.
  A row's excess `a·x − b` is compared with `1e-9 ×` the row's size, `|b| + Σ|aⱼ|·max(1, |xⱼ|)`; both are worked
  exactly as pieces (`exact-residual-math.ts`) and only the sign of their difference is taken, so a miss exactly at the
  allowance is kept and nothing overflows, underflows or rounds. Values count as at least 1, as main's own test counts its right sides, so rounding
  around 0 is not judged against itself. Each bound is judged as the row x ≤ upper or −x ≤ −lower.
- `linear-program-math.ts`: the simplex's point, and the answer from it with whole variables rounded, are judged that
  way, each as a whole point; when both fail, the answer is `#NUM!`. Either may be the one that meets the rows: a near-whole relaxation such
  as 0.9999999 is scipy's answer as it stands, while a relaxation of 1e-7 counted whole meets its rows only once rounded. The simplex, its pivot rules, the bound shift, branch and bound and the work budget are main's,
  unchanged. So an answer either stays exactly main's or becomes `#NUM!`; it never becomes a different point.

## Scope

- In: the "wrongly feasible" direction — a point main returns that misses a stated row or bound by more than that
  row's own share.
- Out (parked, as on main): programs main calls infeasible or unbounded that are not; tiny costs that never enter;
  MILP's absolute prune margin; the work budget's per-pivot charge. QUADPROG, MINIMIZE and QUANTREG do not use this
  simplex.

## Verification

- The issue's formulas and their MILP forms, an inequality form, and review cases that must keep main's answer
  (fixed decimal boxes, cancelling fixed offsets, near-whole relaxations), in `tests/engine/test_linearProgramming.ts`.
- `tests/engine/test_statedProgram.ts`: the judge both ways — met and missed rows of each kind, tiny rows, rounding
  around 0, exact cancellation, infinite and NaN right sides, upper bounds, non-finite points.
- Main's code copied verbatim beside this branch over generated programs, each against scipy: no answer main gets
  right becomes wrong or `#NUM!`. The harness is a scratch script, so the PR records the families, the scipy version
  and the counts on the final head.
- A plain double pass decides rows its rounding bound proves met, before the exact comparison: a generated property in
  `test_statedProgram.ts` holds that it never meets a row the exact comparison refuses.
