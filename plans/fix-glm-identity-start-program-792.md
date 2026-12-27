# Fix: GLM's identity start finds narrow, wide and tall designs' starts (#792)

## Problem

An identity-link GLM without a constant whose projected start is not clearly inside takes the largest-margin start
from a linear program (#681, #783). Three kinds of design still answered #NUM! where a start clearing the margin
exists:

- a narrow margin: the simplex stopped where the objective's gain per pivot was below its own tolerance, short of
  the start the margin needs (the restated program below reaches it with its objective unscaled; scaling t by 1/√ε
  changed no start over a scan of designs near the margin, so it is not kept) (`=GLM(A1:A4,B1:C4,"binomial","identity",FALSE,,,D1:D4)` on the issue's rows);
- a wide design with one column of mixed signs: the program's free coefficients and their bounds made the tableau
  large enough that the simplex ran out of work;
- a tall design: a program over every row passes the tableau's cap, so there was no start at all.

## Change

Codex's design consult on the issue. All in `glm-positive-start-math.ts`; `glm-math.ts` is unchanged.

- The program is restated over nonnegative variables: a column whose entries share a sign is turned to it (turning
  it against its sign lowers every mean at the same terms); a column of mixed signs is split into its two signs; a
  column of zeros drops out. That leaves every row's mean at least t and every row's terms at most 1, with no
  bound rows, and the same optimum.
- The program is solved over a working set of rows: every row where the whole program fits the tableau's cap, else
  the rows the all-ones point misses most. After each solve, the rows outside the set whose mean is below the set's
  smallest, or whose terms are above its largest, join it, the worst of each kind first. With none, the solution is
  the whole program's optimum. Solves, tableau cells and the solver's work across solves are capped; on a cap the
  best point over the whole design so far is kept.
- Each one-signed column's variable is then raised as far as the largest terms allow: that lowers no mean and raises
  no largest terms, and keeps a column the margin did not need from a share too small to map back.

## Tests

`test_glmNoConstantStart.ts`, against `tests/tools/generate_glm_identity_start_reference.py` (mpmath):

- the issue's narrow rows in several unit pairs, coefficients and standard errors;
- those rows beside further columns, each with its own row, the start within a bounded work;
- those rows beside a thousand more rows, the narrow row first or last;
- a check that the generator's start clears the margin in each case, so #NUM! would be the start's miss;
- `positiveStart` on a tall design: every program within the tableau's cap, and null where its last rows conflict.

Against main's sources four of the tests fail.

## Left out

Disjoint column blocks and dominant-entry signs: the restated program fits the issue's designs without them. A
design whose start the capped search does not reach still answers #NUM!.
