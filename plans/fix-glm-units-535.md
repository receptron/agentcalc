# fix: GLM's fit does not depend on an x's units (#535)

## Problem

`logitDesign` rescaled a GLM column only near the ends of the double range, and IRLS's step test (`settled`)
compares each coefficient step with the coefficient's own size or 1, so a large-magnitude x stopped the fit early.
#511 fixed LOGIT by working every column near 1; GLM was left out because doing the same flipped a pinned
negative binomial identity fit from `#NUM!` to a finite answer: its maximum puts a mean exactly on the family's
edge, and only rounding decided which side it landed.

## Change

- glm.ts passes `nearOneExponent` to `logitDesign`, for every family, so the fix covers GLM's share of #545 too.
- glm-observed-math.ts (pure): where a finite predictor reaches the family's edge (identity link of the Poisson,
  binomial and negative binomial; the binomial's log link, whose edge is η = 0), each row's observed score and
  curvature in the edge's coordinate. Fisher scoring weighs a row beside the edge ever more heavily, so its steps
  stall there and cannot tell an edge maximum from an interior one; the observed curvature stays ordinary.
  `correctionAccepted` takes the observed Newton correction d = X·H⁻¹·U per row and requires every row to stand off
  the edge by more than its rounding, |d| within `CORRECTION_SHARE` of its distance plus rounding (the predictor's,
  and the score sums' carried through H⁻¹), and d not to reach the edge.
- glm-math.ts: for those models a fit IRLS settles, or leaves at its iteration limit, is checked; a failed check
  takes observed Newton steps, halved until they stay inside the range and the likelihood rises (read from the
  directional score where totals cannot resolve the gain), for a bounded number of steps. A curvature that is not
  positive definite, or no improving step, is `#NUM!`.
- Round 3: the score sums are taken exactly (`exactDot`), so the rounding allowance bounds only each term's own
  rounding (round 26: a row the per-column bound refuses is checked again with each score projected onto it through
  X·H⁻¹ first, where H⁻¹'s opposite entries for an uncentered year cancel; with trials past about 2^100 whose scores
  cancel, that projection's own evaluation can still cancel, #649); the binomial log link's terms take 1 − μ from η (`expm1`); y/μ² is divided twice; the negative
  binomial's curvature is factored so it does not cancel; a first IRLS step that leaves the range is halved back
  toward the constant-only fit; the directional rise certifies a move only for a concave likelihood
  (`moveRises`). The negative binomial's identity link is not concave, so its answer is a local maximum, as
  statsmodels' — the docs say so rather than searching the edge for a higher one.
- Round 4: IRLS settles on each row's predictor move against the largest predictor (`glm-settle-math.ts`; also
  against 1 for a dimensionless link), not on coefficient steps with an absolute floor, so tiny or huge outcomes
  settle alike in any units; the start fallback finds a constant column in any units; polishing reads each row's
  likelihood gain from the step's predictor move, summed exactly, so a gain below what two whole log-likelihoods
  resolve still counts; an accepted fit takes one more observed step, settling it to rounding.
- Round 5: each row's move is read against that row's own size Σ|x·β| rather than the largest predictor, so one
  group's magnitude no longer loosens another's; IRLS solves each step for its increment, so the solve's rounding
  scales with the move rather than with the coefficients (Gaussian inverse and log fits with widely spread weights
  had stalled above the settling room); swings compare predictor moves; where an observed model's halvings run out
  beside the edge, the last feasible iterate goes to the observed correction rather than to #NUM!.
- Round 6: a row whose own terms vanish (a Gaussian intercept of exactly 0 at x = 0) had no settling room; each row
  now also settles within the rounding its move carries from the step's working residuals and predictors, bounded by
  Cauchy–Schwarz in W's inner product as √(x·H⁻¹·x)·‖δ‖_W (`settleRounding`). An absolute-value propagation instead
  carries H's condition, which let a Gaussian inverse fit stop while Fisher scoring was still closing in. A Gamma fit's
  log-likelihood near a perfect fit turns on its scale's rounding; the docs say so.
- Round 7: the Cauchy–Schwarz bound used every row's rounding in one norm, so a large group loosened a small one, and
  √(x·H⁻¹·x) grows without bound as a group's weights vanish, so diverging fits settled. The allowance is now the
  row's own weighted hat row, Σₖ |x·H⁻¹·xₖ|·wₖ·δₖ (`hatRounding`): zero across rows no column joins and bounded under
  separation. It is read only for a row the share has not settled, so a fit pays for it only where a row's terms
  vanish. The working residual is formed before its weight, which alone can leave the doubles' range; the step's score
  sums are hoisted; the generated stationarity property now goes through the observed correction.
- Earlier rounds tried a mean within the predictor's rounding of the edge, score stationarity relative to each
  row's room, and per-row mean settling under Fisher scoring. Review defeated each: IRLS settles true edge maxima
  far outside rounding, unequal trials dilute a relative score, the share scaled the rounding allowance, and
  Fisher steps beside the edge move a mean by less than an ulp. The observed correction is invariant to column
  scaling, reads each row's trials through its own likelihood, and keeps rounding outside the share.
- Repeated design rows are merged for IRLS past the first step (glm-rows-math.ts): at any coefficients the rows of
  one x share their mean, so their scores and information are one row's with the weights summed and the weighted
  mean outcome, summed exactly first. Signed outcomes that cancel stay cancelled, so a group whose mean only an
  infinite predictor reaches no longer hides its move inside its residuals' rounding; the lazy hat reading runs over
  distinct rows. Swings count each merged row as many times as it stands for, so a fit without repeats is unchanged.
  A group is merged only where its summed weight is an exact double and its mean keeps its distance to the group's
  least and greatest outcome within 2^−40 of the exact distance; otherwise (a total past the doubles, a few failures
  among 2^53 successes that would round to none or to four) its rows stay apart.
- Each system (first step, increment, final covariance, observed curvature) is solved as it stands first, as on main.
  Only where that is `#NUM!` (an information sum or moment past the doubles) is it solved again shifted by powers of
  two: each row's 1/(V·g′²) scaled before its weight multiplies it, so a merged row's count cannot carry it past the
  doubles; then the weights, the working response, and the outcomes and means the split scores are formed from,
  shifted only to the edge of 2^±240. Any common shift can round a block far below the largest to 0, so it is the
  fallback, never the first try. A column whose own entries, or weights whose blocks, span more than the doubles'
  range can still lose a block to the column's normalization or to that shift, and an observed curvature formed
  from means within a few ulps of the smallest normal can overflow inside its term (#637).
  Where 1/(V·g′²) itself passes the doubles (a starting mean whose fourth power does, under Gaussian inverse) the
  fit is still `#NUM!`.
- Distinct rows can hide the same escape. The settle's rounding allowance (the hat rounding) is kept to the identity
  link, the one link whose predictor can sit at 0 with no settling room; under every other link a row settles only
  within its share, as on main, so IRLS's steady move toward the edge is not read as noise. The increment's scores
  sum the outcome terms w·g′·y and the fitted terms −w·g′·μ exactly apart, so y − μ rounded first does not erase μ.
  Above a mean of ½, a share link's (logit, probit, cloglog) residual is taken as 1 − μ formed from η less 1 − y:
  near μ = 1 the rounded μ fixes η only to ε/(1 − μ), which the step would read as a move and never settle.
- Signed outcomes cancelling to within a few roundings fix their mean only to ε·Σ|y|/|Σy|. Such a Gaussian log or
  inverse fit answers within that share or is `#NUM!`, and which can depend on the units of x (#630). The refusal
  vetoes tried in review rounds 10–14 (escape threshold, identification, sign and zero rules, rank, a hat-rounding
  share) each refused a legitimate fit or accepted a cancellation elsewhere, and are gone.
- covarianceAt splits the dispersion into a power of two and a near-1 part. The covariance keeps that power and the
  weights' as `covarianceExponent` (even), applied to each error after its square root in `coefficientRows`, so a
  variance past the doubles whose error is not still answers.

## Scope

Gamma's identity link cannot reach its edge (its log-likelihood falls without bound as a mean nears 0), and the
other links reach an edge only as the predictor runs off to infinity, which IRLS already refuses. POISSON.REG,
MNLOGIT, ORDLOGIT and COXPH keep their own fits and stay with #545.

## Verification

- tests/engine/test_glmUnits.ts: the binomial strata's slope ln 2 / s and the other families' slope and error
  times s at scales from small to large; Codex's edge maxima (Poisson identity, binomial identity at either edge
  with its complement, unequal trials with a common factor, a zero intercept, a boundary maximum whose score
  vanishes and its two perturbations, the binomial's log link) at scales including a negative one; interior fits
  near the edge, a perfect binomial fit a few ulps under 1, a Gamma fit of tiny outcomes, and groups an absent
  coefficient does not reach; the observed module's parts directly.
- Differential against main over generated ordinary-unit GLM fits of every family and link: no answer moved past the
  differential's tolerance. New answers where main was `#NUM!` match the interior maximum found independently with mpmath;
  new `#NUM!` where main answered are maxima main left with a mean just below 1 on a row of all successes.
- Disabling the acceptance, its rounding floor, its edge-crossing guard, the polishing, its directional rise, the
  log link's parts, the score sums' rounding, the hand-over at the iteration limit, the definiteness test, the
  binomial's upper edge, the exact score sums, the twice-divided ratio, the log link's expm1, the factored negative
  binomial curvature, the start fallback, or the concavity condition each turns a test red.
- tests/engine/test_glmRows.ts: merging leaves distinct rows exactly as they are and sums repeated ones exactly;
  Gaussian log and inverse are #NUM! for a zero-mean group and fit a positive one at several units; many copies of
  the OLS rows fit as the rows once; Gaussian inverse and Poisson identity match their closed-form coefficient and
  error where the weights pass the doubles. Removing the merge, rounding a lone row's outcome, or leaving any of the
  four systems unscaled each turns a test red; swings ignoring the counts is argued (no generated input separates it).
