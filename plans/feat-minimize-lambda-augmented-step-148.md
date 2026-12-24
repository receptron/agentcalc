# feat: scipy's augmented step for LAMBDA rows in MINIMIZE (#148)

## Goal

Where a LAMBDA row's linearisation cannot be met, go on as scipy's SLSQP does instead of answering `#N/A`
(the issue's case 3: `=MINIMIZE(LAMBDA(p,(p-2)^2),0,0,2,,,,,,LAMBDA(p,1-p^3))`, where scipy reaches 2). Design
option A of the Codex consult on #148: port scipy's augmented solve for LAMBDA rows; linear-only results unchanged.

## Design

- `slsqp-lambda-step-math.ts` (new, pure) takes the subproblem step with a constraint LAMBDA in the order of
  slsqp.c's `lsq` and its retry:
  - scipy's failure statuses on the rows first (equality rank, status 6; reduction or solve overflow; least-squares
    rank, status 5 or 7): `#NUM!`, as before. Singular equalities as many as the free coordinates are scipy's
    `mode 6 && n == meq`, which it turns into inconsistency: the augmented step, not `#NUM!`.
  - The plain step stands where lsq finds the rows consistent: the box keeps no row out of reach, the clipped step
    meets every linearised row within its rounding, and the least-distance denominator holds. These three tests
    were the `#N/A` gates; they now decide consistency.
  - Otherwise scipy's augmented step: δ ∈ [0, 1] one more coordinate, δ's least-squares weight scipy's starting one (curvature its
    square), made heavier by scipy's factor on each of scipy's retries while the solve fails or loses its
    denominator, then `#NUM!` (status 4). The failure statuses are checked on the augmented rows too. The step keeps the solve's
    own multipliers, which carry δ's curvature onto a relaxed row as scipy's do (scipy's trace on case 3: the row's
    multiplier is δ's curvature less a rounding), and is marked `inconsistent`.
- `slsqp-math.ts`: an `inconsistent` step skips Kraft's first-order test before the search (scipy's `badlin`);
  the test after the search still applies, as `badlin` is local to slsqp.c's call and the post-search test runs in
  the next call. The `#N/A` gates for LAMBDA rows are gone. A stall from an infeasible point with B the identity
  stays `#N/A` with a constraint LAMBDA (restoration is still not tried).
- `slsqp-subproblem-math.ts`: `plainStep` split out of `subproblemStep`, and `augmentedInput` builds the augmented
  subproblem. The linear-only path (`subproblemStep`, its relaxed fallback with its own weight and fitted
  multipliers, restoration) is unchanged.

## Departures from scipy (docs/functions.md)

- Where scipy's augmented step moves only through its solver's rounding (a row whose differenced slope at the start
  is rounding-sized beside its value), the exact augmented step is 0 with δ = 1 and the search stalls: `#N/A`, where scipy reaches the
  minimum. Those reference cases keep that `engine_error` with the reason.
- Where scipy runs out of iterations short of the minimum (status 9), the engine can reach it; where scipy calls a
  point converged that misses a row no point meets by its last double, the engine answers `#NUM!`.

## Verification

- Reference fixture regenerated (x86_64 Accelerate build): the flat-row overrides compare against scipy's answers,
  except those scipy reaches only through its rounding; the regression formulas from #364 are reference cases at
  scipy's answers, except the one where scipy fails (status 8), which is `#NUM!`.
- Linear-only results: old and new `constrainedMinimum` side by side over generated linear-only problems, whole
  results compared (the count is in the PR).
- Mutations of each new rule checked against the suites. The weight, the multipliers, the three consistency tests,
  the square-singular rule and the augmented failure statuses are each caught. Three are not, and no formula found
  tells them apart from scipy's behaviour: skipping the first-order test (an augmented step's multiplier times its
  row's value is δ's curvature times δ, far above the test's threshold unless δ is negligible, which is where lsq
  finds the rows consistent), and the retries and their growth (the probes that lose the first attempt end in a
  scipy failure either way). They stay as scipy's code has them.
