# Fix #138: judge generated QUADPROG answers against an exact reference

## Problem

The generated QUADPROG properties judge an answer with `checkFeasible` and `checkStationary`. Both use a rounding allowance estimated from x alone. That estimate cannot see which rows the solver used, so it is too strict for some correct answers and too loose for some wrong ones (#138).

The failing seeds on main at ff8f1ec2 are reproduced:

- `QUADPROG_SEED=362896`, trial 108. Q = 0, integer data. The exact answer is x = [−3, 0]; QUADPROG returns x₂ = 2⁻⁵⁵. Row 0 (5·x₂ ≤ 0) is judged against its own terms at x, which are tiny, so the rounding of 0 fails it.
- `QUADPROG_SEED=721786`, trial 40. Q = 0, integer data. The exact answer has x₃ = 0; QUADPROG returns 1.67e-16, and equality 0 (4·x₁ + 4·x₃ = 0) fails the same way.
- `QUADPROG_SCALE_SEED=897814` and `QUADPROG_SCALE_SEED=259066` also fail, in the rescaled property.
- 420221 and 592224 pass since #203.

In each case the solver's answer is right; the oracle is wrong.

## Fix

Give the generated properties an exact reference, as #138 proposes. The solver is unchanged.

- **Exact optimal value f\*.** The generator's programs are small: n ≤ 5, at most 4 inequalities and 2 equalities, and a finite box. Every double is a rational, so the program can be solved exactly with BigInt fractions.
  - Enumerate the sets S of constraints that contain every equality, have at most n members, and have linearly independent normals.
  - For each S, solve the KKT system [Q A_Sᵀ; A_S 0] exactly. Skip S when the system is singular.
  - Keep each solution that is exactly feasible; f\* is the least objective among them.
  - Why this finds the optimum: the optimal set is a polytope, because the box is finite. At a vertex v of that polytope, Q is definite on the null space of v's active normals; otherwise a direction there would keep v optimal or improve it. An independent subset of those normals spanning the same row space gives a nonsingular KKT system whose solution is v. Every other feasible candidate has f ≥ f\*.
  - If the enumeration is too slow, solve only the subsets of the constraints that are nearly active at QUADPROG's x (within 1e-6 of scale). Fall back to the full enumeration only when that finds no certificate.
- **The checks on QUADPROG's answer x:**
  - Objective: |f(x) − f\*| is within CLOSE_SHARE of the objective's terms at x. This replaces `checkStationary` in the generated properties. A wrong point that is feasible, or feasible within rounding, has f(x) > f\* by more than rounding. An infeasible point that beats f\* fails too.
  - Feasibility: each row's and bound's violation must be within CLOSE_SHARE × Σ|a_k| × max|x_j| (+|b|). That scale comes from the whole answer rather than the row's own terms at x, so the rounding of 0 that the solve carries from x's other entries is covered (362896, 721786).
  - The sampled "a feasible point does better" check stays.
- **The hand-written checker tests** (`test_quadraticProgramChecks.ts`, `test_quadraticProgramCertificates.ts`) and the other suites keep `checkFeasible` and `checkStationary` as they are.
- **The rescaled property** (`test_quadraticProgramScale.ts`) gets the same exact reference, computed on the rescaled program's data.

## Decisions

- **Exact reference rather than a solver-side cleanup of x.** #138 names both. Cleaning up x would change the solver's answers in order to suit the oracle, and the issue says the solver is right. Recorded as the recommended option, taken while the user was away.
- **Objective against f\* instead of a KKT certificate.** f\* is unique even when the optimal x is not (Q = 0 programs often have an optimal edge), so there is no tolerance on which multipliers to fit.

## Tests

- Regressions, each failing on main and passing after: `QUADPROG_SEED` 362896 and 721786; `QUADPROG_SCALE_SEED` 897814, 259066 and 420221; 592224 as a control.
- The exact reference itself, both ways:
  - hand programs with a known f\*: a vertex, an optimal edge (Q = 0), a semidefinite Q with a flat direction, and a degenerate vertex;
  - a wrong x rejected: #138's round-30 and round-31 programs, where the objective is above f\* or x is infeasible beyond the allowance.
- A seed sweep over the generated properties. Measure run time; keep the trial count and the CI budget as they are.
