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
  - The augmented step is stated as what is permitted (review rounds 1–3 each found a δ ≈ 1 false success while the
    rule listed bad cases, rounds 5–7 each found a way past a projection onto the rows it leaves whole, and rounds 8–10
    each found a way past retries built on the solver's δ). It is a plain solve with each missed row's value kept at a
    fixed share h = 1 − δ, formed without δ, so the solver holds the box, the rows the relaxation leaves whole and
    their coupling. h = 0 is taken with that solve's multipliers where they press δ onto its bound at least as hard as
    δ's curvature ρ² pulls it off. Otherwise h is the least share the augmented step, clamped into the box, itself
    sheds from a missed row, read from J·d (near δ = 1 the solver's 1 − δ is mostly rounding); a row whose value is within the rounding of its own J·d counts as
    met. That step is permitted only where the solve succeeds and still lowers every missed row. The step carries h
    itself, and the search's first-order change reads it, since 1 − (1 − h) rounds away an h far below 1's spacing. Anything else is
    h = 0 with the augmented solve's multipliers, or `#NUM!` where that solve fails.
  - Every step is clamped into the box before slsqp reads it, as lsq clamps its solve.
  - With a constraint LAMBDA, Kraft's test after the search is taken before the next subproblem is solved, as scipy
    returns there before calling lsq again; linear-only searches keep their order.
  - Equalities as many as the free coordinates, full rank, are solved alone with the bounds skipped and the step
    clipped, as scipy's lsei (`me == n`) and lsq's clamp do.
- `slsqp-math.ts`: an `inconsistent` step skips Kraft's first-order test before the search (scipy's `badlin`);
  the test after the search still applies, as `badlin` is local to slsqp.c's call and the post-search test runs in
  the next call. The `#N/A` gates for LAMBDA rows are gone. A stall from an infeasible point with B the identity
  stays `#N/A` with a constraint LAMBDA (restoration is still not tried).
- `slsqp-subproblem-math.ts`: `plainStep` split out of `subproblemStep`, and `augmentedInput` builds the augmented
  subproblem. The linear-only path (`subproblemStep`, its relaxed fallback with its own weight and fitted
  multipliers, restoration) is unchanged.

## Departures from scipy (docs/functions.md)

- Where scipy's augmented step moves only through its solver's rounding (a row whose differenced slope at the start
  is small beside its value, or a first lsei answer past δ's bound that lsq clamps), the exact augmented step is 0
  with δ = 1 and the search stalls: `#N/A`, where scipy reaches the minimum or fails later. Those reference cases
  keep that `engine_error` with the reason.
- Where the bounds keep a row out of reach by less than scipy's least-distance solve resolves, scipy reads the row as
  met and can stop at the start; the engine takes the augmented step and goes on.
- Where scipy runs out of iterations short of the minimum (status 9), the engine can reach it; where scipy calls a
  point converged that misses a row no point meets by its last double, the engine answers `#NUM!`.

## Verification

- Reference fixture regenerated (x86_64 Accelerate build): the flat-row overrides compare against scipy's answers,
  except those scipy reaches only through its rounding; the regression formulas from #364 are reference cases at
  scipy's answers, except the one where scipy fails (status 8), which is `#NUM!`.
- Linear-only results: old and new `constrainedMinimum` side by side over generated linear-only problems, whole
  results compared (the count is in the PR).
- Mutations of each new rule checked against the suites. The weight, the multipliers, the three consistency tests,
  the square rules, the whole relaxation, the augmented failure statuses and the skipped first-order test (through
  the out-of-reach departure above) are each caught. The progress gate on the interior step is not either: a solve at a positive share meets each missed row at that share, so it always sheds some. The retries and their growth are not: in the probes where scipy
  retries, the whole relaxation reaches the same step at once. They stay as scipy's code has them.
