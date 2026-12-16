# fix: the QUADPROG KKT check tries more than one set of weights (#149)

## Problem

`test_quadraticProgram.ts` fails for `QUADPROG_SEED=103238`, in `checkStationary` (`quadraticProgramChecks.ts`).

- **Trial 8.** The program is ½·25·x₂² − 2x₂, with x₁ absent from the objective. Rows hold x₁ to [−2.832, −2.66].
  - The exact optimum is x₂ = 2/25 with objective −0.08, and any x₁ in that interval.
  - QUADPROG answers objective −0.08, x₂ one ulp from 2/25, and x₁ = −2.66.
  - scipy 1.18.1's SLSQP answers −0.08 and x₂ = 0.08, with another x₁ in the interval.
  - So the solver is right, and the check is wrong.
- **Why the check fails.** At QUADPROG's x the gradient −(Q·x + c) is [0, 2⁻⁵²], which is only rounding.
  - The check fits the active normals to it with bounded least squares, and checks the one set of weights that fit gives.
  - The fit puts a weight of 4.4e-17 on the active row's normal [2, 4]. That weight's share of entry 0 is then held against entry 0's own terms, which are 0.
  - No weights (λ = 0) meet every entry, but the check never tries them.

## Fix

The fix is in the test checker only. The solver is unchanged, and so are the tolerances main applies: each entry is held to SLACK of its own terms and of the terms the weights take there.

- What changes is which weights are tried. SLACK at an entry with large terms can hide a real descent there, which main caught only because its one fit left a weight elsewhere (review round 8), so both new candidates are held to the rounding they are tried for rather than SLACK (review rounds 8 and 9): half of CLOSE_SHARE for their residual, the other half for the rounding of the sums the check computes (review round 13).
- The check tries the fitted weights in three forms:
  - as fitted;
  - with weights below CLOSE_SHARE of the largest contribution counted as 0 (main's rule);
  - with weights below CLOSE_SHARE of the largest contribution or of the largest gradient term counted as 0.
- Main's candidate is judged exactly as main judges it, so nothing main passes is rejected. The two new candidates must also keep their arithmetic (review rounds 5 and 6): a finite entry size, and every nonzero weight × nonzero coefficient and every Q_kj × x_j of the gradient a normal double (review round 7), since below that a product loses its digits; and few enough terms in each entry's sums that their rounding stays within the other half of CLOSE_SHARE (review rounds 12 and 13).
- **A first design** moved x within the rounding it carries (an allowance from `coupledSizes`). Codex review rounds 1 to 4 kept finding wrong points it accepted: a move along Q's null space, past a held bound or row, or through a chain of equalities. That allowance is estimated from x alone, which is #138's problem, so this PR leaves tolerances alone.

## Tests

tests/engine/test_quadraticProgramCertificates.ts, kept apart from the existing checker tests. Each case is tested both ways.

- Seed 103238's program, and the same constraints with a steeper curvature (review round 4).
- An x at the rounding of 0 solved through a row with a larger one.
- A fixed variable whose two bounds share an entry, and a 1e-15 bound multiplier beside a larger one (review round 2): main's zeroing drops a weight each needs.
- Points that must still be rejected:
  - a descent along Q's null space;
  - a gradient off by a huge amount beside a huge entry;
  - descents beside steep coefficients, with x₁ on its bound or on a held row;
  - a point that a chain of equalities links to its optimum.
  - a point whose gradient terms overflow, one whose weight vanishes from an entry by underflow, and one whose gradient entry does.
  - a descent at an entry with large terms, where the dropped weight acted only at an entry with no gradient (review round 8).
  - a descent the unzeroed fit leaves within SLACK but well beyond rounding (review round 9).
  - a descent hidden by hundreds of gradient terms each rounded away (review round 12).
  - a descent that such rounding and the residual hide together (review round 13).
- Main's certificate still passes at either end of the doubles: a subnormal multiplier, and one whose entry size overflows.
- Every existing reject case still rejects.
- A sweep compares the old and new checker over generated programs. The new one rejects nothing the old one passed.
- `QUADPROG_SCALE_SEED=592224`, listed on #138 as a KKT case, passes.

## Left to #138

`QUADPROG_SEED=362896` and the scale seeds 897814 and 420221 are not fixed here.

- In 362896 and 420221, a variable is a few ε where the exact answer is its bound 0, so the checker does not count the bound as held.
- The checker cannot see where that rounding came from by looking at x. These need #138's remedy: an exact reference, or a solver-side cleanup of the final x.
- A generated program where x₁ = 9e-34 is the rounding of 0 with no normal at its entry fails here as on main; it needs an allowance, not a certificate.
