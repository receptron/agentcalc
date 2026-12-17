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
  - Enumerate the sets S of constraints (equalities included, so a repeated or empty equality can stay out) with at most n members.
  - For each S, solve the KKT system [Q A_Sᵀ; A_S 0] exactly. Skip S when the system is singular.
  - S certifies the optimum when its point is exactly feasible (every row, every equality) and each inequality's multiplier is ≥ 0: a convex program's KKT point is a global minimiser. The first certified S gives f\*.
  - Why some S certifies: the optimal set is a polytope, because the box is finite. At a vertex v of it, Q is definite on the null space of v's active normals. Take the equalities' independent part and, by Carathéodory, inequality multipliers on a subset that keeps them independent; extend that to a basis of the active normals' row space. Its KKT system is nonsingular, its solution is v, and its multipliers have the right signs.
  - The sets of the rows nearly active at QUADPROG's x are tried first, larger first; every set only when none of those certifies. Which sets are tried changes only run time, never f\*.
- **The checks on QUADPROG's answer x** (`quadraticProgramVerdict.ts`), each computed exactly:
  - Feasibility: each row's and box side's miss must be within CLOSE_SHARE × Σ|a_k| × max_j|x_j|. That scale comes from the whole answer rather than the row's own terms at x, so the rounding of 0 that the solve carries from x's other entries is covered (362896, 721786). A met row's |b| is at most that size, so it is left out.
  - Objective: |f(x) − f\*| within what an error of CLOSE_SHARE × max_j|x_j| per entry moves f: that error times |∇f(x)|₁, plus ½·Σ|Q_ij| times its square. This replaces `checkStationary` in the generated properties. The gradient is summed exactly, so large terms that cancel in it (#203 round 10) do not widen the allowance, as a share of the objective's own terms at x would.
  - Curvature: each entry of Q·x within Σ_j|Q_ij| × CLOSE_SHARE × max_j|x_j| of Q·x\*. Q·x is the same at every optimum of a convex program, and along Q's curved directions f(x) − f\* is only second order in x's error, so the objective check alone would let a point far off a unique optimum through.
  - These are residuals, as main's checkers judged them: they accept every x\* + δ with each |δ_j| within the answer's rounding. They do not bound the distance to the feasible or optimal set, which ill-conditioned rows can make large while every residual is within rounding.
  - The sampled "a feasible point does better" check stays.
- **The hand-written checker tests** (`test_quadraticProgramChecks.ts`, `test_quadraticProgramCertificates.ts`) and the other suites keep `checkFeasible` and `checkStationary` as they are.
- **The rescaled property** (`test_quadraticProgramScale.ts`) accepts QUADPROG's answer y when either strict verdict passes: the rescaled program's own exact reference at y (rows, Q·x, objective), or the original's at x = s·y mapped back in fractions. Rounding can also move a degenerate vertex, so the rounded program's exact optimum lies elsewhere while y is the original's optimum (CI, QUADPROG_SCALE_SEED=284320); there only the original's verdict holds, and in round 5's chain only the rescaled one. In this property both verdicts check rows and objective but not Q·x: rescaling by up to 1e±12 can leave the KKT system so ill-conditioned (condition number near 1e8 at QUADPROG_SCALE_SEED=214008) that a backward-stable answer's forward error, which Q·x measures, exceeds its allowance. The main property keeps Q·x. Its decimal factors round, so the rescaled program is not the original, and where rows chain the rounding moves the optimum by more than the original's allowance at the mapped-back x (Codex round 5). When the rounded data are exactly infeasible, which an exact phase 1 (`exactFeasibility.ts`, simplex with Bland's rule on fractions) proves, there is no optimum to judge by; then the mapped-back x need only meet the original's rows, and the property's existing RESCALED_SHARE gap to the original's answer judges the objective. The same fallback applies when the rescaled Q, rounded to doubles, is not exactly positive semidefinite (an exact principal-minor test, `exactSemidefinite.ts`): such a program is not convex, so a KKT point need not be its optimum (Codex round 6). The main property keeps the full verdict.
- **Phase 1 also runs before the enumeration**, so an infeasible program returns null without trying every set.

## Decisions

- **Exact reference rather than a solver-side cleanup of x.** #138 names both. Cleaning up x would change the solver's answers in order to suit the oracle, and the issue says the solver is right. Recorded as the recommended option, taken while the user was away.
- **The rescaled property against its own program, with a fallback** (option A on the PR). The user chose it after Codex round 5 showed the original-program verdict rejecting a correct answer. The fallback for an indefinite rounded Q (option A1) is also the user's choice, after Codex round 6. Accepting either verdict (option B1) is the user's choice too, after the CI failure at QUADPROG_SCALE_SEED=284320. Dropping Q·x in the rescaled property only (option C1) is the user's choice as well, after the gate failure at QUADPROG_SCALE_SEED=214008: forward error is unreachable at the rescaled conditioning.
- **Objective against f\* instead of a KKT certificate.** f\* is unique even when the optimal x is not (Q = 0 programs often have an optimal edge), so there is no tolerance on which multipliers to fit.

## Tests

- Regressions, each failing on main's checkers and passing after, as fixed programs in `test_quadraticProgramExact.ts`: the failing trial of `QUADPROG_SEED` 362896 and 721786 and of `QUADPROG_SCALE_SEED` 897814 and 259066.
- The exact reference itself, both ways:
  - hand programs with a known f\*: a vertex, an optimal edge (Q = 0), a semidefinite Q with a flat direction, a degenerate vertex, repeated and empty equalities, a fractional optimum, an infeasible program;
  - a wrong x rejected: #138's round-30 and round-31 programs and #203's round-10 programs (cancelling large gradient terms); each allowance just met and just missed.
- The rescaled verdict, both ways: round 5's chain program accepted at its own optimum (and rejected by the original's), an answer short of that optimum rejected; an exactly infeasible rescaled program falling back, accepting an answer that meets the original's rows and rejecting one that misses. Phase 1 on feasible, boundary, degenerate and infeasible rows. QUADPROG_SCALE_SEED=284320 trial 158 accepted only by the original's verdict, and an answer both verdicts reject. QUADPROG_SCALE_SEED=214008 trial 130 accepted on rows and objective though Q·x fails in both programs, and an answer whose objective misses rejected. Exact determinants and positive semidefiniteness both ways, with Codex round 6's rounded Q as a regression.
- A mutation check: each decision above inverted in turn; the tests must fail.
- A seed sweep over the generated properties, the failing and passing seeds above among them. The trial count stays.
