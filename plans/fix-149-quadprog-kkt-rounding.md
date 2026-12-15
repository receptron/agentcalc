# fix: the QUADPROG KKT check allows a gradient its rounding (#149)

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

The fix is in the test checker only; the solver is unchanged. In `isCombination`:

- A weight whose contribution is below CLOSE_SHARE of the largest gradient term now counts as 0. A weight below
  CLOSE_SHARE of the largest contribution already did. Zeroing a weight cannot certify a point, because the weights left
  must still meet every entry.
- Each gradient entry is also allowed its rounding, `gradientRounding`: CLOSE_SHARE × Σ_j |Q_kj| × the coupled size of
  x_j. That is the rounding Q·x carries from entries solved on larger ones, and no more, as `rowSlack` allows a row.

## Tests

tests/engine/test_quadraticProgramChecks.ts. Each new test fails with its own rule removed.

- Seed 103238's program:
  - QUADPROG's answer and [−2.66, 0.08] pass;
  - x₂ = 0.07 is rejected.
- The second form's program:
  - x₁ at the rounding of 0 passes;
  - x₁ = 1e-6 is rejected.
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
