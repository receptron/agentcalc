# fix: MINIMIZE's SLSQP does not stop on a step a rounding-taught curvature shrank (#837)

## Cause

On linear rows, a scaled program whose f is large and curved has B = I underestimate the curvature badly. The
multiplier, and so Powell's penalty, comes out too small, the merit test rejects every trial along d, and Kraft's
search takes its last trial whatever it does: a step far shorter than the gradient's difference step √ε. Across such
a step the two differenced gradients differ only by f's rounding over √ε, so BFGS learns a curvature from noise, often
orders of magnitude too large. A later step that this B chooses can then fall below Kraft's accuracy in length while f
is still far above the minimum, and the step-length test answers converged there (seed 934845, trial 30: on the row,
f far above QUADPROG's optimum). slsqp.c updates and tests the same way; scipy did not stop here only because its own
subproblem arithmetic took another path.

Skipping the noisy update instead was tried and rejected: the same noise is what lifts B out of the stall in many
programs that converge correctly today, and a seed sweep turned them into unconverged answers.

## Fix

`isUnresolvedStep` (`slsqp-unresolved-step-math.ts`, pure) says when a step's y is rounding alone: the step is shorter
than √ε and every slope change is within a few units of f's rounding over each end's difference step. On linear rows
the state records that B has learned from such a step since it last started afresh. A step shorter than Kraft's
accuracy chosen by such a B is not taken as settled; B starts afresh from the new point instead. A stop on |Δf| below
the accuracy is unchanged, and the constraint-LAMBDA path, which reproduces slsqp.c's arithmetic, is untouched.

## Tests

`test_minimizeUnresolvedStep.ts` pins the failing program (MINIMIZE now answers QUADPROG's optimum) and covers
`isUnresolvedStep` both ways. A seeded sweep of the generated-program properties, main against this branch, is in the PR.
