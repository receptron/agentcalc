# fix: MINIMIZE's SLSQP does not stop on a step a rounding-taught curvature shrank (#837)

## Cause

On linear rows, a scaled program whose f is large and curved can leave B underestimating the curvature badly after
its first step (the identity's search succeeds; the next one, from an infeasible point, does not). The multiplier, and
so Powell's penalty, comes out too small, the merit test rejects every trial along d, and Kraft's search takes its
last trial whatever it does: a step far shorter than the gradient's difference step √ε. Across such
a step the two differenced gradients differ only by f's rounding over √ε, so BFGS learns a curvature from noise, often
orders of magnitude too large. A later step that this B chooses can then fall below Kraft's accuracy in length while f
is still far above the minimum, and the step-length test answers converged there (seed 934845, trial 30: on the row,
f far above QUADPROG's optimum). slsqp.c updates and tests the same way; scipy did not stop here only because its own
subproblem arithmetic took another path.

Skipping the noisy update instead was tried and rejected: the same noise is what lifts B out of the stall in many
programs that converge correctly today, and a seed sweep turned them into unconverged answers.

## Fix

`isUnresolvedStep` (`slsqp-unresolved-step-math.ts`, pure) says when a step's y is rounding alone: the step is shorter
than √ε and every slope change is within a few units of f's rounding over the width each end's slope was actually
differenced over (`differencedGradient` now reports those widths, fallback probes included). On linear rows the state
records that B has learned from such a step since it last started afresh; a B that starts afresh, including where BFGS
itself resets it, has not. A step shorter than Kraft's accuracy that such a B chose is marked, and the mark survives B
starting afresh.

Where Kraft's tests would stop at a feasible point only because of that mark, the stop is accepted only once the
identity's step from that point finds no sufficient fall of the penalty (Kraft's search ends on its last trial, or
misses). Where the identity's search does find one, the search moves on from the point it found, with B the identity.
A stop that also holds on |Δf| or on the first-order test is unchanged, and so is every iteration at an infeasible
point. The constraint-LAMBDA path, which reproduces slsqp.c's arithmetic, is untouched. A marked stop that the budget
leaves no room to verify ends unconverged, as any search the budget cuts short does.

Resetting B and carrying on without that check was tried and rejected: from a true minimum, the identity's search can
take a worsening last trial and answer worse than main, or spend the iteration limit.

## Tests

`test_minimizeUnresolvedStep.ts` pins the failing program (MINIMIZE now answers QUADPROG's optimum), a strongly curved
equality search that must still stop at once within MINIMIZE's budget, a feasible minimum the identity's step cannot
leave, the width of a fallback probe, and covers
`isUnresolvedStep` both ways. A seeded sweep of the generated-program properties, main against this branch, is in the PR.
