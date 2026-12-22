# fix: the rescaled QUADPROG verdict allows the row deficit at a large-multiplier vertex (#425)

## Problem

`tests/engine/test_quadraticProgramScale.ts` fails for `QUADPROG_SCALE_SEED=814020`, on main too. Trial 35's rescaled
program ends at the right full-rank vertex. Its rows are met within their allowance, but the vertex's multipliers are
near 1E15, so those row misses carry the objective below the exact minimum by more than the verdict's entry-error
allowance (`objectiveFaults`).

## Decision

- Consult 1 decided ENGINE and recommended refining the final vertex onto its working rows. PR #428 implemented that,
  and three review rounds each found new P1s in when the refined point may be accepted: slack rows forced tight, box
  truncation, tighter rows crossed, hidden negative multipliers, infinite multipliers, and the shared SLSQP path.
- Consult 2 (after those rounds) reversed it to option D. The documented contract is row feasibility to rounding, and
  main's answer meets it. Its objective deficit is fully explained by the actual row misses weighted by the exact
  multipliers (the quadratic remainder is negligible). Exact certification of a refined point (option B) cannot pass
  this seed, because the exact vertex is not representable in binary64. Exact blocking sums in the search (option C)
  do not remove the failure.

## Change

- The engine is unchanged from main.
- `tests/engine/quadraticProgramExact.ts`: `certifiedOptimum` also returns the active rows and their exact multipliers.
  `exactOptimum` is its x.
- `tests/engine/quadraticProgramVerdict.ts`: `rowDeficitAllowance` is Σ|μᵢ| times the answer's actual miss of active
  row i. `objectiveFaults` adds it only where f(x) is below the optimum. Only the rescaled program's own verdict in
  `rescaledAnswerFaults` uses it. Ordinary verdicts, Q·x and feasibility checks are unchanged.
- Where the deficit is needed to pass, the unexplained change, ½dᵀQd (d = x − x*) plus Σ μᵢ times the slack x leaves
  on each certified active inequality or bound, must also fit the objective allowance: the deficit bounds every point below the optimum, so alone it would pass a descent along a direction no
  row constrains (review rounds 4–5).
- `docs/functions.md` states the effect, under the QUADPROG correction bullet.

## Tests

- `tests/engine/test_quadraticProgramRescaledVerdict.ts` has the seed's programs and main's answer. The answer meets
  the rows, fails the objective-only check in both programs, passes the rescaled verdict with fallback `"none"`, and
  QUADPROG's own live answer passes.
- An answer off the vertex is still rejected.
- The rule is tested on a one-variable program in both directions. The deficit is μ times the miss, and 0 where the row
  is met. It covers f below the optimum by that much and no more, and it never covers f above the optimum.
