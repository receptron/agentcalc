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
  - Solve the free variables' least squares: the SVD minimum-norm solution in `pseudo-inverse-math.ts`, with numpy
    lstsq's cut-off, max(m, n)·ε.
  - When that solution lies in the box, take it as it is; otherwise step to the nearest bound and fix each variable
    that meets it exactly on it. Neither a share that rounds to 1 nor x + (z − x) can be trusted to land on z.
  - Stop when no bound's gradient points in, past a running bound on its rounding error (which scales with b and x).
  - Lawson and Hanson's test (the freed variable must move into the box) prevents cycling.
  - It solves in units where each column of A is divided by a power of two near its largest entry, which is exact and
    cannot overflow, then maps x back; so the SVD's rank cut-off does not depend on how the columns are scaled. The
    residual is computed from the x answered, since unscaling can round an entry of x away.
- NNLS is the box 0..∞.
- A and b reuse LINPROG's readers: blank cells are 0, text is #VALUE!, and an error cell is the answer. Bounds are one
  row or one column, read keeping blank cells from a reference or from a call such as TAKE. A blank, "-inf" or a value
  at or below -1E+308 for lower, and "inf" or a value at or above 1E+308 for upper, is no bound.

## Errors

- A lower bound not strictly below its upper is #NUM!; scipy raises for it.
- Sizes that disagree, an empty A, a bound line that is neither one value nor one per x, or a bound table of several
  rows and columns, is #VALUE!.
- A finite bound that overflows when scaled, or an answer that is not finite, is #NUM!.
- A search past its step budget is #NUM!. Each step lowers the residual, so the budget is never reached in practice.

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

## Docs

- docs/functions.md: the names in the list, and a section beside LINPROG's.
