# NNLS and LSQ.LINEAR (receptron/GUIChatPluginSpreadsheet#1727, first part)

#1727 asks for QUADPROG, NNLS, LSQ.LINEAR and constraints in MINIMIZE, and names its own order: NNLS and
LSQ.LINEAR first, then QUADPROG, then SLSQP constraints in MINIMIZE. This PR is the first part.

## What

- `NNLS(A, b)`: the x ≥ 0 minimising ‖A·x − b‖, as scipy 1.18.1 `optimize.nnls`.
- `LSQ.LINEAR(A, b, [lower], [upper])`: the x in the box minimising ‖A·x − b‖, as `optimize.lsq_linear(bounds=…)`.
- Both spill x, then the residual norm, down a column. The residual norm is nnls's `rnorm`, and lsq_linear's `cost`
  is half its square.

## How

- One rule, `bounded-least-squares-math.ts`: Stark and Parker's bounded-variable least squares, which is Lawson and
  Hanson's NNLS active set with two-sided bounds.
  - Start from 0, or from the bound nearest it when the box excludes 0. Starting on a distant bound would make the
    free solution cancel against it.
  - Free the bound variable whose gradient points furthest into the box.
  - Solve the free variables' least squares with `least-squares-solve-math.ts`, a pure module of its own:
    - each column of A is shifted by a power of two (exact) into [1, 2), and the target only as far as it must to stay
      within 2^±450, as LAPACK's gelsd scales b: nothing overflows, small entries beside a large one keep their digits,
      and the rank test does not depend on scale;
    - before each reflector the row holding the column's largest entry is swapped to the top (Powell and Reid's row
      pivoting), so a reflector does not subtract a large target entry from a small one and lose it;
    - a tall or square A is reduced by Householder QR without forming Q (`qrReduction` in factorization-math.ts,
      the reflectors MQR uses), in time linear in the rows;
    - R is solved by back substitution when its singular values all lie above numpy lstsq's cut-off, max(m, n)·ε of
      the largest, and otherwise by its SVD, the minimum-norm solution in the shifted columns' units; a wide A goes to
      the SVD directly. The cut-off is judged on the shifted columns, so it does not depend on a column's units; near it
      a direction numpy keeps may be dropped, or the reverse. R's diagonal is not trusted for rank: exactly dependent integer columns can leave it well
      above the cut-off;
    - refinement solves again for the exact residual while the step lowers it by more than rounding, which recovers what the reflectors'
      rounding or the target's lost. The bounded solver hands it the residual of the whole system, b − A·x with the
      held variables in, since the target it passes, b − A·x_held, is itself rounded. For a tall A of full rank each
      step first solves Rᵀ·R·d = Aᵀ·r with Aᵀ·r worked exactly (Björck's corrected seminormal equations): applying the
      reflectors to r sums in floating point and can drop many small terms beside two large ones that cancel. Where R
      is rank deficient, and for a wide A whose R is trapezoidal, the step is d = R⁺·z for the minimum-norm z with
      Rᵀ·z = Aᵀ·r, both through the same shape-aware solve with the cut-off.
  - When that solution lies in the box, take it as it is; otherwise step to the nearest bound and fix each variable
    that meets it exactly on it. Neither a share that rounds to 1 nor x + (z − x) can be trusted to land on z.
  - Stop when no bound's gradient points in, past a bound on its rounding error, ε·Σᵢ |aᵢⱼ·rᵢ| (the
    dot product is exact and rounded once, and each residual entry is rounded once, so this is all the rounding there
    is; it does not grow with the number of rows, so zero rows cannot hide a gradient). A free variable also enters
    when its own gradient passes limit (a)'s normwise backward error, ε·‖aⱼ‖·(‖r‖ + ‖b‖ + ‖A‖_F·‖x‖), and takes the
    axis move: an axis move keeps one column's gain without re-solving the others, which can leave them off their
    stationary point. A componentwise bound is not enough here: it shrinks with x, so an optimum at 0 is crept toward
    by coordinate moves until the budget runs out, and a system whose residual can reach 0 chases the rounding of x. Each gradient entry is an exact dot product with
    its column shifted by a power of two into [1, 2); the residual is not shifted, so a small entry beside a large one
    keeps its gradient.
  - The search's budget counts moves, not candidates: a variable set aside costs none, and at most one per variable
    comes between two moves, since a move clears them.
  - Axis moves of free variables have their own cap, separate from that budget (user decision 2026-12-14, round 26).
    Near the rank cut-off such moves make exact progress in a direction the free solve drops, but only by small steps;
    when the cap is reached free variables stop entering and the point reached is answered, never `#NUM!`. Accepted
    limit (b) says the answer near the cut-off may stop short of the optimum; the move budget gives `#NUM!` only under
    limit (f).
  - Lawson and Hanson's test (the freed variable must move into the box), and a progress test (freeing it must lower
    the residual by more than rounding), prevent cycling. The change in ‖r‖² is worked from the step, ‖A·d‖² − 2·(A·d)·r,
    not from two rounded residuals, which can both round to the same value when a large unrelated entry dominates.
    A·d and the whole test are carried as scaled numbers (`residual-change-math.ts`), so a step whose effect lies past
    either end of the number range is still judged; the reported norm is worked the same way. A move the rounded test
    cannot tell (its gain within the bound, as when a rounding step of a large free variable rides along) is decided by
    the exact sign of ‖b − A·next‖² − ‖b − A·current‖² in BigInt (`residualChangeSign`), so an exact gain is never
    refused and an exact loss never taken. A move that rounding alone made inward is set aside like one that moved out.
  - The search starts as scipy's bvls does: the least squares of all the variables, each held to the box (the
    bound-based start when that solution is not finite). Freeing bounds one at a time from the box's corner can take
    more moves than any budget linear in the variables. The variable freed next is the bound one whose gradient
    points furthest into the box in the caller's units, as scipy's bvls picks it.
  - `scaleExponent` (equilibration.ts, shared) now corrects Math.log2 rounding a value just below a power of two up,
    so the shift brings the largest entry into [1, 2) as it states; the column shifts here depend on that for exact
    scale invariance.
  - When freeing a variable with the others fails (the free variables' rounding steps outweigh its gain, or their
    minimum-norm solution leads it out of the box), the variable alone is moved to the least residual along its own
    axis, held to the box, if that lowers the exact residual; the free variables are then solved again and kept only
    if that lowers it further. Every move taken lowers the exact residual, so no active set recurs.
  - x and the bounds stay in the caller's units throughout, so no bound can over- or underflow by scaling.
  - Residuals and dot products come from `exact-residual-math.ts`: each product split into its rounding and its exact
    error (Dekker), the row summed exactly (Shewchuk's partials, as Python's math.fsum) and rounded once. Entries past
    2^±450 are shifted to their mantissas first, the row summed at its largest power, and a row whose terms are too far
    apart for one power, or whose answer is subnormal, is summed in BigInt (`dyadic-sum-math.ts`). So a product past
    either end of the range is no error when the sum is not. Terms that cancel keep the
    small one, and the noise bound scales with the residual rather than with the terms.
- NNLS is the box 0..∞.
- A and b reuse LINPROG's readers: blank cells are 0, text is #VALUE!, and an error cell is the answer. Bounds are one
  row or one column, read keeping blank cells from a reference or from a call such as TAKE. A blank, "-inf" or a value
  at or below -1E+308 for lower, and "inf" or a value at or above 1E+308 for upper, is no bound.

## Errors

- A lower bound not strictly below its upper is #NUM!; scipy raises for it.
- Sizes that disagree, an empty A, a bound line that is neither one value nor one per x, or a bound table of several
  rows and columns, is #VALUE!.
- An answer outside the box or not finite, as when the residual b − A·x or b less the held variables' terms passes the
  largest number, is #NUM!; a term of A·x past it is no error when the residual is not. A step whose free
  solution passes the largest number is #NUM! too, since there is no step to take toward it (scipy can still answer
  such a case; this answers no wrong x instead).
- Accepted limit: with values within a small factor of the largest number, a value on the way (a partial step toward a
  bound, the norm worked from rounded residual entries) can pass it and the answer is #NUM! where it need not be.
- Accepted limit (by the user): an input built as a worst case for the active-set search (Klee-Minty-like) can need
  more moves than the search allows and answers #NUM!; scipy's bvls stops unconverged on such inputs.
- Accuracy contract (accepted by the user): LAPACK's backward error in A and b. x is the exact minimiser of a problem
  whose A and b differ by rounding, so with a large least residual x can be off by about ε·‖r‖·cond(A), and where
  large variables cancel the residual can exceed the least one by about ε·|A|·|x|, as in scipy.
- Step shares and moves are worked on halved differences, so a bound and a value of opposite sign near the largest
  number do not overflow.
- A search past its step budget is #NUM!. Each step lowers the residual, so the budget is reached only by inputs built
  as worst cases (limit (f)); free-variable axis moves past their cap end the search with the point reached.

## Tests

- Fixture from `tests/tools/generate_bounded_least_squares_reference.py` (scipy 1.18.1, numpy 2.5.5). The residual
  norm is pinned always. x is pinned only where A has full column rank: there the minimiser is unique, while with
  rank deficiency nnls and bvls pick different minimisers of equal residual.
- The argument rules, both ways.
- Generated properties with a printed seed (`BOUNDED_LSQ_SEED`):
  - x stays in the box;
  - the gradient conditions hold (at a lower bound the gradient does not point down, at an upper bound not up, and
    free variables have zero gradient);
  - no sampled point in the box does better;
  - NNLS equals LSQ.LINEAR with bounds 0 and ∞.
- The fixture includes columns that are an integer combination of the others, not only copies.
- `exact-residual-math.ts` against the exact dyadic oracle in `tests/engine/exactDyadic.ts` (`EXACT_RESIDUAL_SEED`),
  products from 2^-1040 to 2^1040.
- `residual-change-math.ts` against the same oracle (`RESIDUAL_CHANGE_SEED`): the progress test agrees with the exact
  change wherever it is past rounding, the norm with the norm of the exact residual, and `residualChangeSign` with the
  exact sign of the change over moves of a few last places.

## Docs

- docs/functions.md: the names in the list, and a section beside LINPROG's.
