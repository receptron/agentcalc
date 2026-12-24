# feat: nonlinear (LAMBDA) constraints in MINIMIZE and MAXIMIZE (part of #148)

## Goal

g_ub and g_eq after b_eq: LAMBDAs of x for g_ub(x) ≤ 0 and g_eq(x) = 0, as the rest of
receptron/GUIChatPluginSpreadsheet#1727. #143 shipped linear rows only, because filters around the QP kept failing on
differenced rows that are nearly dependent or nearly zero.

## Design

- Readers (`minimize-constraint-args.ts`): restored from the #143 branch history — a LAMBDA's numbers in reading order,
  its own error, or "not numbers" (`#VALUE!`); the count fixed at the start.
- Search (`slsqp-math.ts`): LAMBDA values follow the linear rows; their Jacobian is scipy's forward differences
  (`forwardJacobian`, the same step as f's gradient). A budget without room for the start's values and their first
  differences is `#NUM!` before any call, as for f alone; otherwise f's error at the start comes first, a
  constraint's error at the start is the answer, later it rejects the point (never taken, not even as Kraft's last
  trial). Every LAMBDA call
  counts against the budget. Each row goes through the ordinary SLSQP subproblem, as scipy's does.
- One rule for what the search cannot do (`slsqp-unmet-math.ts`, pure): the linearised rows count as unmeetable
  where the relaxed subproblem's δ is near 1 at a point that misses a row (linear rows alone, as before) or, with a
  constraint LAMBDA, wherever δ is above 0 (the subproblem answers δ = 0 wherever it meets the rows unrelaxed), even
  at a point within the rows' tolerance. With a LAMBDA the answer there is `#N/A`, and restoration is not
  tried: both a relaxed step and the Gauss–Newton step follow a differenced slope, and a relaxed step can land where
  Kraft's tests hold short of the minimum (an increasing f with a row whose slope at the start is tiny stopped at
  the far end of the box, where scipy reaches the row's crossing). An error is the answer rather than such a point.
  This covers a violated row whose differenced slope is 0 or rounding, a step past the bounds, and rows whose
  linearisations contradict.
- With a constraint LAMBDA the subproblem's step, clipped into the box as the search takes it, must also meet every
  linearised row to rounding of max(1, its terms); the subproblem can answer δ = 0 while accepting a miss within its
  own tolerance, and the clipped step can then cross a row and stop the search short of the minimum. A row whose
  linearisation stays on its wrong side over the whole box (positive for an inequality, off 0 on one side for an
  equality) by more than its sum's rounding (n terms: n·ε·Σ|terms|) is also
  `#N/A`, however small the miss, so scaling a row down cannot slip it under that allowance. Elsewhere the
  stops are scipy's: first-order points (a maximum included), a forward difference reading curvature as slope, and
  rows scaled within the tolerance everywhere.
- Accepted as documented limits (review round n4; scipy reaches the minimum in each, the engine stops elsewhere
  without an error):
  - rows that each reach 0 in the box but miss jointly by a tolerance-sized amount (a joint check, bounds propagated
    across rows, is the way to close this; it is a leftover):
    `=MINIMIZE(LAMBDA(p,0.25*(INDEX(p,1)-0.5)^2+INDEX(p,2)^2),{0,0},{0,-1},1,,,,,,LAMBDA(p,(1.0000000001-INDEX(p,1)-INDEX(p,1)^4)/1024+INDEX(p,2)),LAMBDA(p,INDEX(p,2)))`
    and `=MINIMIZE(LAMBDA(p,0.25*(INDEX(p,1)-0.5)^2+INDEX(p,2)^2),{0,0},0,2,,,,,,LAMBDA(p,HSTACK(1.0000000000004-INDEX(p,1)-INDEX(p,1)^4,SUM(p)-1)))`;
  - the linear-row rounding limit with g_ub:
    `=MINIMIZE(LAMBDA(p,0.12*INDEX(p,1)+0.25*INDEX(p,2)^2),{0,64},,,,,,,,LAMBDA(p,6400-INDEX(p,1)+(INDEX(p,1)*(INDEX(p,1)-6400)/1E6)^4))`;
  - the linear-row cancellation limit with g_eq:
    `=MINIMIZE(LAMBDA(p,2^46*(INDEX(p,1)-INDEX(p,2))-SUM(p)),{0,0},0,1,,,,,,,LAMBDA(p,INDEX(p,1)-INDEX(p,2)))`;
  - the linear rows' limit where a subproblem's multipliers are not unique (review round n5), with a LAMBDA row whose
    linearisation at the start is the redundant row of the linear example (pinned in the suite's documented limits):
    `=MINIMIZE(LAMBDA(p,-INDEX(p,1)-3*INDEX(p,2)+2*INDEX(p,2)^2),{2,0},,,,{1,0;0,1},{1;1},,,LAMBDA(p,SUM(p)-2-INDEX(p,2)^5))`.
- A LAMBDA's failure at a trial or a difference ahead does not end the search (scipy can stop there with status 5 or 6; a failed trial does not always stop it, review round n19): a trial where it fails is
  rejected, and a difference where it fails ahead is taken behind. Where it fails at the start, or both ahead and
  behind (or ahead where the box leaves no room behind), its error is the answer (review round n28). A convergence verdict is permitted only where no
  such failure shaped the last move: its search rejected no trial, no LAMBDA column was taken behind at the point it
  left or at the point it reached, and no search from that point since rejected one (B may start afresh there).
  Otherwise the answer is unconverged (`#NUM!`): shrunken steps settle the absolute tests, and a column behind can
  read the slope wrong, both off the minimum (review rounds n7, n8; decided with two Codex consults). Earlier
  failures can still leave their mark in B and the penalty weights; that solver history is accepted, as scipy's own
  stops on a descent slope are. A step turned back by the box is scipy's own, not a failure.
- With a constraint LAMBDA, scipy's own equality rank test (lsei in slsqp.c: an RQ diagonal of the linearised
  equalities below machine epsilon, absolute, the subproblem's status 6, which scipy's driver reports as 4 and retries
  where the equalities number the coordinates) gives `#NUM!` (`slsqp-equality-rank-math.ts`, LAPACK's
  dgerq2 Householder RQ, since Gram–Schmidt rounds to the other side of epsilon on nearly dependent rows (review
  round n14); a diagonal within the factor's rounding of epsilon ((64 + its length)·ε of its row's norm, as a long row's small squares can each round away, review round n17; plus the same share of each row below weighted by the row's coefficient on it in R, solved through R's triangle, as small pivots below magnify rounding into the row, review rounds n18–n19; rows that do not couple add nothing; and, as the span of the rows below can turn by θ = share·Σⱼ‖col j of R⁻¹‖·‖row j‖ (capped at 1), the first-order part times (1 + θ) plus |diagonal|·θ², review round n20; the rows below enter both terms only where some reflector rounded them, so an already triangular block adds nothing, review round n21 (a reflector whose span meets a row's nonzero entries counts even where its weight cancels to 0 here, since a BLAS can round that weight otherwise, review round n31); and only rows of the row's own group (rows linked by shared nonzero columns, a reflector's own diagonal column counted as shared since the implicit 1 of v writes it), a filter on the allowance only, every reflector still applied to every row, review rounds n22 and n27; and none of that where no reflector from below moved an entry at or left of the row's diagonal (its own reflector reads only untouched entries or entries exact signed swaps moved, so its band is the rounding of that prefix as the swaps left it), review rounds n23, n27 and n28; a moved row is never singular where the entries of its prefix no rounded reflector wrote (a column counts as written wherever a lower reflector's span meets the row's nonzeros) already have a norm past ε, since the diagonal is at least their norm, and its own term covers only the columns some reflector from below read, review round n28; consult 8 (option C): a diagonal below that first-order rowwise band, (64 + n)·ε times its own norm plus the weighted norms of the rounded rows below in its group, can be `#NUM!` where scipy answers even when dgerq2's particular arithmetic is exact, a documented limit, one way only, review round n29; consult 9 (option B): that limit covers the band as tested, ε plus B; the (1 + θ) factor, like the θ² term, counts only where θ ≥ 0.01, and a signed swap moving an entry earlier rounding wrote counts as rounding, review round n30. With a constraint LAMBDA the search stops after scipy's default 100 iterations (its mode 9, `#NUM!`), review round n32; the 100th move is then checked by its own test (change in f or step) with every other check of an iteration, but no stationarity verdict and no further move, review round n33. With a constraint LAMBDA the engine moves from, or accepts, only an iterate where scipy's plain least-distance denominator fac = 1/(1 + ‖z‖²) exceeds 4(n + 1)ε times the larger of 1 and fac·Σ|hⱼλⱼ| (scipy's hᵀy can cancel between rows, round n38; hⱼ each row's value at the equality-only step, the box's multipliers from stationarity, on each side d rests on or QUADPROG held with a positive multiplier, since d can stop a rounding inside a held side, round n39; ‖z‖² summed as Σ Dᵢ(Lᵀa)ᵢ², each entry one exact dot, so no product with B cancels it, round n38) (`slsqp-least-distance-math.ts`; z the step's distance in B's metric from the equality-only step, unmeasurable counted as lost; n the free coordinates); otherwise `#NUM!` before any verdict or move. scipy's retry after status 4 is not modelled, so `#NUM!` where that retry goes on to answer is a documented limit, one way only (consult 10, option B, superseding the retry rule of rounds n34–n36). Consult 11 (option A, round n40): before the least-distance check, the engine also moves from or accepts an iterate only where scipy's least-squares rank test certainly passes (`slsqp-least-squares-math.ts`): E = D^½·Lᵀ unscaled over the free coordinates, restricted to the equalities' null space; with any inequality or finite free side σmin must clear ε (lsi, status 5), else √ε·σmax (DGELSY, status 7). Every |Rⱼⱼ| of an orthonormal restriction is at least its σmin, and DGELSY's incremental estimates lie within [σmin, σmax], so clearing the thresholds by 64(n + 1)ε‖E‖_F (times 1 + κ of the unit-length equality rows when the restriction is measured rather than E itself, whose σmin and σmax bound every orthonormal restriction's) means scipy passes; `#NUM!` in that band where scipy answers is a documented limit, one way only (0lsq). Round n42: an equality reflector whose α − β overflows makes the rank test singular (scipy goes on to status 5), and an inequality row whose full-space least-distance column [g·E⁻¹, h] has a norm above 2⁻¹⁶·MAX (about 2.7E303) makes the denominator unresolved (scipy's NNLS overflows, status 4); the full-space column stands in for scipy's reduced one. Consult 12 (option B, round n43): scipy's status 3 (its NNLS exhausting 3m inner iterations in ldp) is not modelled; QUADPROG solves the subproblem and MINIMIZE can go on or answer a point Kraft's absolute tests accept where scipy errors (ledger 0nnls, a documented solver difference outside the one-way guarantee). Round n45: a subproblem the learned curvature leaves unsolved is `#NUM!` where that curvature fails the least-squares test, instead of starting B afresh; round n59 refuses where lsei's triangular solve for the equalities overflows (scipy's status 6) and takes slsqp.c's damping numerator sᵀBs − 0.2·sᵀBs; round n58 applies the equalities' reflectors to the inequality rows, as lsei's dormr2 does, and refuses where that overflows (scipy fails, status 5); round n57 measures the equalities' condition on the shifted rows; round n56 keeps slsqp.c's damping target 0.2·sᵀBs as a damped update's denominator with constraint LAMBDAs (recomputing it let cancellation reach 0 and reset B where scipy's update overflows, status 5), and applies the rank test's rounding share before a row's norm; round n55 sized the rank test's inverse columns by that share before back substitution; consult 14 accepts 0h in that form and records a limit: where the engine and scipy take the same subproblem step but their multipliers differ by rounding, cancellation in the Lagrangian gradient can carry the difference through BFGS to a different path, end or status, including a stop at a nonminimum where scipy fails (the n54 formula below 2^960: scipy's first multiplier is 1 less an ulp); round n54 adds the same bound through the learned factor, |v| + ‖g·E⁻¹‖·‖E·x‖ (scipy's status 4 at 2^979 for the formula whose BFGS factor carries the pair past the doubles), and folds each row's size into its inverse column in the equality rank test (an equality of 2^990 over one of 2^-40 overflowed the weight though scipy answers); round n53 widened 0h's bound to |v| + ‖g‖·‖x‖, x the step the equalities alone would take, which also bounds the terms scipy's equality reduction and lsi's QR rotate g and x into (scipy's status 4 for the free-rotation formula at 2^1001 is caught; n52's formula, where scipy answers at 2^1001, is now refused there, one way), and shifts each equality row near 1 before the least-squares test's null space (an equality of 2^1023 overflowed that basis's reflector though scipy answers); round n51 (consult 13, ledger 0h) replaced round n50's left-to-right sum: an inequality row whose |v| + Σ|gₖ·xₖ| is not finite counts as unrepresentable, which bounds every order of the same terms (the four-product formula: scipy's status 4 at 2^997 is caught; at 2^996 scipy's order stays finite and answers, and the engine refuses, a stated one-way limit; the two-product formulas of round n50, where scipy answers at 2^997, are now refused there too, one way, and stop where scipy does at 2^996), while overflow from scipy's equality reduction rotating g and x stays in scope; round n50 counted an inequality row whose h overflows as scipy forms it, as unrepresentable (scipy's status 4 at 2^998; at 2^997 scipy stops short at z = 0 with status 0, as the engine then did), and names the reference build, the Accelerate-linked x86_64 wheels, as the OpenBLAS build swaps n49's statuses; round n48 counts a reflector whose update of a row above overflows (τ times the weight, or an entry it writes) as unrepresentable, as scipy's dgerqf leaves a nonfinite reduction there (status 7 or 5; at 1E300 scipy stops at the start with status 0, as the engine does); and round n47 gives the clipped-step test the same shared shift, so the sum of its terms' sizes cannot overflow into an infinite allowance; the reach test forms each extremal product from the mantissas and exponents of its factors, then shifts the value and every product by the power of two that brings the largest near 1 (round n46), so neither a subnormal product nor a far bound can hide a row out of reach or invent a reach. Consult 6 (option B): near ε the verdict is build-dependent in scipy itself, a documented limit; the band is not refined further for disagreements within 1e-6 ε times the diagonal's condition; consult 7 (option B): the θ term's over-rejection where θ ≥ 0.01 (lower rows nearly dependent, a diagonal of order 1E-13 of its row's size) is a documented limit too, one way only; a signed-swap reflector (diagonal entry 0, one other entry) whose weight and two updates are exact sums (TwoSum) rounds nothing, so it marks neither its own row nor the rows it moves, provided its computed v is exactly ±1 and τ exactly 1, review rounds n25–n26; the θ² term counts only where θ ≥ 0.01 (0r+'s threshold): θ overstates the actual turn by the share's margin, so below it the turn moves a diagonal by less than 0r's millionth of ε, review round n26; constraint rows × coordinates above MAX_TABLE_CELLS are `#NUM!` before the Jacobian is built, with a constraint LAMBDA only, review rounds n19–n20) counts as singular too, since
  scipy's own verdict there turns on its BLAS's summation order (review rounds n15–n16 found pairs a summation order decides);
  consult 5: an equality LAMBDA whose differenced slope equals a linear
  equality's exactly is then `#NUM!` where the linearised rows can be met (`#N/A` first otherwise), though scipy may reach the minimum, and the reference case says so), over the free coordinates only, as scipy drops fixed ones; none free, no test), after the
  `#N/A` checks; more equality rows than free coordinates, where at least one is free, are `#NUM!` before it (scipy's status 2, review round n13),
  as rounding can leave a further row a residual past epsilon: a flat differenced equality otherwise stops at a false minimum where
  scipy reports failure (review round n9; scipy 1.18.1 run: status 6 for the equality, status 0 at the same point for
  the inequality, which stays parity).
- Accepted as a documented limit (review round n11, Codex consult 3): a LAMBDA row flat where it is met, whose
  forward difference reads curvature or rounding as slope, can stop at a false minimum without an error, equality or
  inequality alike, even where scipy, which differences the linear rows too, takes another step or stops with its rank
  error. The engine keeps linear rows exact; the n9/n10 rank test stays on the Jacobian the search uses.
- Accepted as a documented limit (review round n12, Codex consult 4): wherever scipy's forward difference of a linear
  row loses a nonzero coefficient, the engine keeps it exactly, so Kraft's absolute tests may stop short of a
  minimum scipy reaches, or the engine answers where scipy reports a singular equality, regular LAMBDA rows included.
- Twins: a LAMBDA row that repeats another up to its differences' rounding can stop on a false minimum, sometimes
  where scipy goes on. Documented as a limit; a rank decision over twin rows stays open on #148.
- With no LAMBDA rows nothing changes, so previously valid calls without LAMBDA rows are unchanged (the arity grows
  by g_ub and g_eq, so a call with blank trailing slots past the former last argument, formerly `#ERROR!`, is now
  accepted).

## Verification

- `tests/tools/generate_minimize_nonlinear_reference.py` → `fixtures/minimize-nonlinear-reference.json` (scipy
  1.18.1). Cases the engine now answers with an error carry `engine_error` and a one-line `reason`, scipy's answer
  kept beside them so a later part of #148 can restore them.
- `tests/engine/test_slsqpUnmet.ts`: the rule both ways, with and without LAMBDA rows.
- Differential: MINIMIZE/MAXIMIZE formulas and `constrainedMinimum` without LAMBDA constraints, old against new over
  generated programs, must agree exactly.

## Leftovers (removed from this PR, to rebuild as a deliberate design)

Superseded by `plans/feat-minimize-lambda-augmented-step-148.md`: scipy's augmented step, not this design, now goes on
past an unmeetable linearisation.

An earlier version of this PR went on past an unmeetable linearisation instead of answering `#N/A`. Review found
silent wrong answers on smooth rows in what happened after a row was left out, so it is not shipped here:

- Flat-row rule: a differenced row left out of the subproblem where its gradient over the free coordinates is
  exactly 0, or small beside its value and a one-sided second-order difference along it (on the forward probe's side,
  over a distance set by the moved coordinates) is within its own rounding of 0. It assumed g smooth over the
  measurement's span.
- Past a left-out missed row: f's step searched on the penalty as an ordinary step, B updated after it; restoration
  once such a step settles short of the rows; only Kraft's stationarity test may end the search after such a step.
- Retry: the first state from which such a step was taken kept; once restoration dead-ends, restoration from there
  once, brought back among halvings to the point nearest that state that still meets the rows.
- Overflow: restoration's miss compared on a common scale where the squared misses overflow.
- Open findings against that design: restoration overshooting a crossing; a total miss against per-row tolerance for
  a scaled row; the nearest halving landing on a strict maximum; Kraft's stationarity accepting a descending point.
  A rebuild must answer these before it ships.
- Not from this PR: f's forward difference at a bound, where the probe ahead fails and the bound leaves no room
  behind, reads as a zero slope (main does the same without LAMBDA rows).
