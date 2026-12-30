# fix: judge QUADPROG's Q·x and objective against the optimum its own row rounding moves to (#1001)

## Symptom

`QUADPROG_SEED=925807` fails "stays feasible, reaches the exact optimal value, and beats feasible points": Q·x and the
objective sit off the exact optimum's by more than the verdict allows.

## Evidence (solver or test?)

- The program's exact optimum is the drawn integer point; cvxpy (Clarabel) agrees on it and on its value.
- Five rows are active there, so they alone fix x: a vertex. Their matrix is ill-conditioned and the multipliers are
  large.
- QUADPROG's answer meets every row within about one rounding of its terms: backward stable.
- `numpy.linalg.solve` (LAPACK LU) on exactly those five rows, the vertex's own system, fails the same verdict the same
  way. No backward-stable double solve can give the forward accuracy the verdict asked for.

So the test's claim is wrong for this program class, not the solver: the verdict held Q·x and the objective to the
entry error `CLOSE_SHARE × max|x|` around the exact optimum, a forward-error claim that fails wherever the active rows
fix x through an ill-conditioned system.

## What must hold

x is, within its entry error along Q's directions, the exact optimum of a program whose active rows' right sides each
move by at most their rounding allowance. The move is not free: it is x's own miss on each active row. So:

1. Take the certified optimum's active set and x's exact miss on each of its rows.
2. When every miss is within that row's allowance (`Σ|a_k| × CLOSE_SHARE × max|x_j|`, the feasibility check's), solve
   the same active set's KKT system exactly with those right sides moved, and accept it as the reference only when it
   certifies for the moved program (every other row met exactly, inequality multipliers ≥ 0).
3. Otherwise keep the unmoved optimum. Then judge Q·x and the objective against the reference as before.

With every miss zero the reference is the old one. At a vertex the moved optimum is x itself, so only the rows judge
it, which is all a rounded solve can promise there.

## Scope

- Only the default verdict ("rows, Q·x and objective"). The rescaled verdicts keep their own handling (row deficit,
  rows and objective) and are unchanged.
- No solver change.

## Tests

- The seed's program pinned in `test_quadraticProgram.ts`.
- Verdict tests in `test_quadraticProgramExact.ts`: QUADPROG's answer to it accepted; a point that leaves an active row
  slack by more than its allowance rejected (the move is not taken).
- A capped seed sweep around the seed, old verdict against new.
