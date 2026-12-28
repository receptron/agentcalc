# Fix: GLM's identity start finds narrow, wide and tall designs' starts (#792)

## Problem

An identity-link GLM without a constant whose projected start is not clearly inside takes the largest-margin start
from a linear program (#681, #783). Three kinds of design still answered #NUM! where a start clearing the margin
exists:

- a narrow margin: the simplex stopped where the objective's gain per pivot was below its own tolerance, short of
  the start the margin needs (`=GLM(A1:A4,B1:C4,"binomial","identity",FALSE,,,D1:D4)` on the issue's rows);
- a wide design with one column of mixed signs: the program's free coefficients and their bounds made the tableau
  large enough that the simplex ran out of work;
- a tall design: a program over every row passes the tableau's cap, so there was no start at all.

## Change

Codex's design consult on the issue, and three review rounds. `glm-math.ts` only imports the start margin from the
start module now, so the two cannot drift apart.

- `glm-free-margin-math.ts` keeps the existing program ("maximise t over (d, u, t) with every row's mean at least t,
  every row's terms Σ|Aᵢⱼ|uⱼ at most 1 and u ≥ |d|", through LINPROG) unchanged. `positiveStart` tries it first
  wherever its tableau fits the cap, and takes its point wherever that point clears GLM's margin. Every start the
  existing program found that GLM could use is therefore found again, bit for bit; a differential run over generated
  designs confirmed it.
- Only where that point is missing or does not clear the margin does the oriented program run
  (`orientedStart`). Each column whose entries share a sign gets one nonnegative variable for that sign. Each column
  of mixed signs gets two, one per sign. A column of zeros gets none. The optimum is the same in exact arithmetic,
  with no bound rows, so its tableau is far smaller.
  - The objective counts t in units of GLM's start margin, √ε, so a gain the margin needs is not below the
    simplex's tolerance.
  - It goes to the simplex directly, not through LINPROG, whose stated-row check refused points the start can use.
    The point is judged over the whole design instead.
  - It is solved over a working set of rows: every row where the whole program fits the tableau's cap, else the
    rows the all-ones point misses most. After each solve, the rows outside the set whose mean is below the set's
    smallest, or whose terms are above its largest, join it, the worst of each kind first. Solves and tableau cells
    are capped, and every pivot of every solve counts against one work budget. On a cap the best point over the
    whole design so far is kept.
  - Each one-signed column's variable is then raised as far as the largest terms allow. That lowers no mean and
    raises no largest terms, and keeps a column the margin did not need from a share too small to map back. The
    raised point and then the point as found are tried, the first clearing the margin taken.
- The start spends at most two work budgets: the free program's and the oriented search's.

## Tests

`test_glmNoConstantStart.ts`, against `tests/tools/generate_glm_identity_start_reference.py` (mpmath):

- the issue's narrow rows in several unit pairs, coefficients and standard errors;
- those rows beside further columns, each with its own row, the start within a bounded work;
- those rows beside a thousand more rows, the narrow row first or last;
- a check that the generator's start clears the margin in each case, so #NUM! would be the start's miss;
- Codex's nine designs that the existing program fitted and earlier revisions of this change did not, against the
  generator's references;
- `positiveStart` on a tall design: every program within the tableau's cap, and null where its last rows conflict;
- `positiveStart`'s order: the free program's start taken bit for bit with the oriented program refused; the free
  program run once and then the oriented one where it finds nothing; the free program run up to its tableau's cap
  and not past it;
- `orientedStart`: one work budget across its search's programs; the raise keeping a column from underflowing; the
  found point taken where raising would overflow or round a mean past the margin; and the margin reached where the
  last gain is below the simplex's tolerance in t's own units.

Against main's sources the narrow, wide and tall cases fail.

## Left out

Disjoint column blocks and dominant-entry signs: the restated program fits the issue's designs without them. A
design whose start the capped search does not reach still answers #NUM!.
