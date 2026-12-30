# fix: judge generated QUADPROG answers against the optimum their own row rounding moves to (#1001)

## Symptom

`QUADPROG_SEED=925807` fails "stays feasible, reaches the exact optimal value, and beats feasible points": Q·x and the
objective sit off the exact optimum's by more than the verdict allows.

## Evidence (solver or test?)

- The program's exact optimum is the drawn integer point; cvxpy (Clarabel) agrees on it and on its value.
- Five rows are active there, so they alone fix x: a vertex. Their matrix is ill-conditioned and the multipliers are
  large.
- QUADPROG's answer meets every active row within about one rounding of its terms: backward stable.
- Whether a double solve of those five rows also meets the old allowance depends on the elimination: LAPACK's LU
  (`numpy.linalg.solve`) fails it the same way, plain partial pivoting in the rows' written order passes it (Codex,
  round 1). Backward stability alone does not guarantee the accuracy the verdict asked for.

So the generated test's claim is the defect, not the solver: it held Q·x and the objective to the entry error
`CLOSE_SHARE × max|x|` around the exact optimum, a forward-error claim that a backward-stable answer need not meet
where the active rows fix x through an ill-conditioned system.

## What the generated check now asserts

x is, within its entry error along Q's directions, the exact optimum of a program whose active rows' right sides each
move by at most their own rounding. The move is not free: it is x's own miss on each active row.

1. Take the certified optimum's active set and x's exact miss on each of its rows.
2. When every miss is within `CLOSE_SHARE × (Σ|a_k·x_k| + |b|)`, the row's own terms at x, solve the same active set's
   KKT system exactly with those right sides moved, and take it as the reference only when it certifies for the moved
   program (every other row met exactly, inequality multipliers ≥ 0).
3. Otherwise keep the unmoved optimum. Then judge Q·x and the objective against the reference as before.
4. The generated check accepts x when the plain checks do, and otherwise when these do. The moved reference alone can
   be the stricter: where a move leaves a direction free, an answer within its entry error of the exact optimum can
   miss the moved one (Codex, round 5, `QUADPROG_SEED=426`). So the generated check never rejects what main's accepts.

A box side never moves (its allowed move is 0): QUADPROG meets a bound exactly (docs/functions.md, "x lies within its
box"), so an answer past one is not rounding (Codex, round 2, `QUADPROG_SEED=548`).

The bound counts only the row's own terms: the feasibility allowance (`Σ|a_k| × CLOSE_SHARE × max|x|`) would excuse a
slack row beside a large entry (#138 rounds 30 and 31).

## Scope

- Only the generated check (`checkOptimal`) and the seed's pin opt in (`GENERATED_CHECKS`). The default verdict stays
  strict: a hand program's row of tiny coefficient (`x + 2⁻⁴⁵·y ≤ 1 + 2⁻⁴⁶`) leaves a stalled iterate a
  rounding-sized slack that hides a whole step, and the moved reference would accept it (Codex, round 1). The hand
  regressions pin exactly such stalls.
- The rescaled verdicts are unchanged.
- No solver change.

## Tests (`tests/engine/test_quadraticProgramExact.ts`)

- The seed's program pinned, QUADPROG's answer accepted under `GENERATED_CHECKS`.
- A point that leaves an active row slack by more than its own rounding is rejected (the move is not taken), and one
  whose slack lies between the own-terms bound and the feasibility allowance is rejected too.
- A point off the optimum only along Q is rejected under `GENERATED_CHECKS` by Q·x alone.
- `QUADPROG_SEED=548`'s first program: a point just past an upper bound is rejected; QUADPROG's answer is accepted.
- After a move, x is still held to the original rows (the first row past its feasibility allowance) and to the moved
  optimum along a free direction (`QUADPROG_SEED=136`'s first program).
- `QUADPROG_SEED=426`'s first program: a point the plain checks accept and the moved reference alone would not is
  accepted.
- The seed's program also runs through `checkOptimal` in `test_quadraticProgram.ts`.
- The half-step program's stalled point: rejected by the default checks, accepted by `GENERATED_CHECKS`, the optimum
  accepted by both.
- `shiftedOptimum` refuses a move past a zero-slack row outside the active set, and one that turns a zero multiplier
  negative.
- A seed sweep around the seed, origin/main's verdict against this one.
