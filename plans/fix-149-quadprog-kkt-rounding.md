# fix: the QUADPROG KKT check moves x within the rounding it carries (#149)

## Problem

`test_quadraticProgram.ts` fails for `QUADPROG_SEED=103238`, in `checkStationary` (`quadraticProgramChecks.ts`).

- **Trial 8.** The program is ½·25·x₂² − 2x₂, with x₁ absent from the objective. Rows hold x₁ to [−2.832, −2.66].
  - The exact optimum is x₂ = 2/25 with objective −0.08, and any x₁ in that interval.
  - QUADPROG answers objective −0.08, x₂ one ulp from 2/25, and x₁ = −2.66.
  - scipy 1.18.1's SLSQP answers −0.08 and x₂ = 0.08, with another x₁ in the interval.
  - So the solver is right, and the check is wrong.
- **First form.** At QUADPROG's x the gradient −(Q·x + c) is [0, 2⁻⁵²], which is only rounding. The check's NNLS fits a weight
  of 4.4e-17 on the active row's normal [2, 4] to it. It then holds that weight's share of entry 0 against entry 0's own
  terms, which are 0.
- **Second form.** A sweep of generated programs found it.
  - An x_k that is 0 solved through a row, an equality or Q with a larger variable carries a few ε of that variable.
  - 25·x_k is then a residue of about 1e-15. The check holds it to 1e-9 of its own terms, which are just as small.
  - The feasibility check already allows the coupled rounding (`coupledSizes`, `rowSlack`). The KKT check did not.

## Fix

The fix is in the test checker only; the solver is unchanged.

- **The rule.** The KKT check moves x within the rounding it carries. It asks whether −(Q·(x + δ) + c) is a combination
  of the active normals for some δ with |δ_j| ≤ CLOSE_SHARE × x_j's coupled size, the allowance `rowSlack` already uses,
  and x_j + δ_j inside its box. A held row admits x + δ by the same rounding `checkFeasible` admits x itself.
- **The fit.** It runs in two stages:
  - The normals alone are fitted first, exactly as before. If they meet every entry, x passes.
  - Only otherwise, and only when every row of Q, A_ub and A_eq is within QUADPROG's documented span (coefficients
    within about 1E8), δ is fitted with the multipliers in the same bounded least squares. Past that span, x's
    rounding is not CLOSE_SHARE of its coupled size, because a solve divides by the large entries. QUADPROG may
    answer such a program as a nearby one would, so the check there is main's alone. Q's column j is weighed within
    ±that bound (`roundingColumns`).
  - That fit is refined once: what it leaves is fitted again, within the room its weights leave (`refinedWeights`).
    Where two columns share an entry, such as a fixed variable's two bounds, the bounded fit can lose a weight to
    its own rounding. Refinement only finds weights; the entry check is the same.
  - Each entry is held to SLACK of its own terms, as before.
  - The first stage keeps every point the old check passed: with the extra columns, the fit can leave a residue at
    rounding level on an entry whose terms are 0.
- **Why not separate allowances.** Review round 1 showed them wrong in three ways:
  - Rounding moves the gradient only along Q's range, so independent per-entry allowances would hide a descent along
    Q's null space.
  - δ is bounded before Q multiplies it, so a huge entry cannot overflow the allowance.
  - No multiplier is zeroed by the gradient's size, so one as small as the entry it meets stays.
- **The first form.** It needs no special rule: entry 0 holds the normal's weight at 0 once δ can take entry 1's residue.

## Tests

tests/engine/test_quadraticProgramChecks.ts. The seed and second-form tests fail without the rounding columns. Review
round 1's three cases are pinned in both directions.

- Seed 103238's program:
  - QUADPROG's answer and [−2.66, 0.08] pass;
  - x₂ = 0.07 is rejected.
- The second form's program:
  - x₁ at the rounding of 0 passes;
  - x₁ = 1e-6 is rejected.
- Round 1's cases:
  - a multiplier of 1e-15 at an exact optimum is kept;
  - a descent along Q's null space beside entries of 1e14 is rejected;
  - a point off by 1e300 in the gradient beside a Q entry of 1e300 is rejected without overflow.
  - Each case's optimum passes.
- A point the normals meet exactly passes. It fails without the first stage; the sweep found it.
- Review round 2's case: a descent that only a move past a held bound would explain is rejected, and fails without
  the box clip.
- A fixed variable's two bounds sharing an entry: QUADPROG's answer passes, x₃ = 3.9 off its bound is rejected. The answer fails
  without the refinement; the sweep found it.
- Review round 3's cases, with Q spanning 2⁹⁶, are rejected and their optima pass:
  - a move that keeps a bound's multiplier off that bound;
  - a move that crosses a held row.
  - Both fail without the span gate.

Review round 2 also found that main's checker zeroes a tiny bound multiplier beside a larger one. That rule is
main's, and it is unchanged here, so it is left to #138.

- Every existing reject case still rejects.
- A sweep compares the old and new checker over generated programs. The new one rejects nothing the old one passed,
  and it passes every program the generator draws there.
- `QUADPROG_SCALE_SEED=592224`, listed on #138 as a KKT case, passes. It fails with the old checker.

## Left to #138

`QUADPROG_SEED=362896` (and the scale seed 897814) fail in `checkFeasible`.

- In 362896, x₂ is 2⁻⁵⁵ where the exact answer is 0. That is the rounding of a solve that coupled x₂ with x₁ = −3 through
  a row which is slack at the final x.
- The checker cannot see that coupling from x. Linking through every row would accept #138's known-wrong points.
- So these need #138's remedy, not an allowance here.
