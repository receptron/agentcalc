# fix: BAYES.ABTEST's mirrored exact sum holds a small tail relative to itself (#966)

## Problem

When only A's α is summable, `probabilityBBetter` returned `1 − exactBBeatsA(b, a)`. A small P(pB > pA) is then 1
minus a sum near 1 and keeps only the sum's absolute rounding: `=BAYES.ABTEST(9999,19998,10267,22033)` is wrong by
more than its own size, and deeper tails come out many times too large or as 0.

## Change

- `src/engine/functions/ab-test-math.ts`: `mirroredBBeatsA` keeps 1 minus the sum while that answer is at least a
  quarter, where the subtraction magnifies the sum's relative rounding at most threefold. Below it the answer comes
  from `quadratureBBeatsA`, which integrates the tail directly. Where the quadrature cannot place an arm (it answers
  NaN, e.g. A's β under a prior β of 1E-310), 1 minus the sum still answers, as before.
- Within the term budget no finite sum gives the tail itself: B's α is not a whole number within EXACT_TERMS, the sum
  over A's α gives the complement, and the tail is the infinite remainder of that series, which converges only as a
  power of its index.
- Beside a prior β near the smallest double the quadrature can still zero or lose such a tail; that is the
  quadrature's own limit, #972.

## Verification

- `tests/tools/generate_bayes_exact_sum_reference.py` gains the issue's row and a seeded batch of mirrored arms whose
  answers span many decades; rows the engine takes from the large-count quadrature are marked
  `largeCountQuadrature` and held to that quadrature's agreement, the rest to the exact sum's. The former absolute row
  is now held relative to itself. On main the new rows fail.
- A listed row where the quadrature cannot place A's arm checks that 1 minus the sum still answers, to the exact sum's
  agreement.
- Scratch sweeps (not committed) ran main's rule and the new one side by side against mpmath: on every existing
  fixture row that reaches the changed branch, the new answer is no further from the reference. At large counts with
  few terms in A's sum, some moderate answers below a quarter move from the exact sum's digits to the large-count
  quadrature's, which holds fewer; that is the trade for small tails that were wrong outright.
