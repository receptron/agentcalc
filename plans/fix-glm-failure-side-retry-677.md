# fix: GLM binomial identity retries the other side where its fitted means sit nearer their far edge (#677)

## Problem

`failureSide` picks the side a binomial identity GLM is fitted on from the observed shares: it fits on the failures
when some row is nearer all its trials than any row is to none. A row with no successes keeps the fit on the
successes, though the fitted means can still sit within one failure of 1, where 1 − μ keeps only a few bits.

`=GLM(A1:A3,B1:B3,"binomial","identity",FALSE,,,C1:C3)` on (successes, x, trials) rows (0, 1, 1), (N, 1, N),
(1, 1, 1) with N = 8E14 fits the mean 1 − 1/(N + 2). Main's standard error and Pearson χ² are far from the closed
forms √((N + 1)/(N + 2))/(N + 2) and N + 2, which the complemented input does give.

## Fix

Stated as what is permitted: a binomial identity fit is answered only from a side whose upper tail is resolved, that
is, every fitted mean's rounding ε is within √ε of its 1 − μ (`tailResolved`).

- `glm-complement-math.ts`:
  - `complementedSide` gives the failures and the constant column wherever every row's trials less successes is
    exact and the design has a constant column. It allows rows without successes.
  - `failureSide` keeps its rule, now written as "every row has successes", then `complementedSide`, then the
    smallest-share rule. A differential run of the old and new `failureSide` over generated inputs gave no diffs.
  - `tailResolved(means)`.
- `glm.ts`: `resolvedSide` takes the first side's fit where its tail is resolved, and the other side's where that
  one's is. A retried side must also resolve each mean against its predictor's rounding, within √ε of the nearer of μ and
  1 − μ (`predictorsResolved`), so a mean formed by cancellation is not taken as resolved, and its covariance
  through the inverse: each coefficient's Fisher diagonal times its variance within ε's growth to √ε
  (`inversionResolved`). It answers `#NUM!` where no side is resolved, as #677 asks.
  Where the design has no other side (no constant column, or failures not exact), the first fit stands as before.
  Models other than binomial identity fit as before.
- A retry is taken only for a constant-only design (Codex's decision consult in round 4). With more columns a slope
  is a difference of near-equal means that none of the checks certifies, so such a retry is `#NUM!`.
- `successSide` takes a constant-only fit's coefficient exact from the counts wherever either side reflects through
  a constant column, so a retry back onto the successes keeps #692's exact constant.

## Scope

- Only binomial identity GLM. `LOGIT` and `POISSON.REG` keep their paths.
- The side is chosen by the resolution of 1 − μ, never by standard errors.
- The threshold leaves every existing GLM suite unchanged, including the near-edge and calendar-year cases.

## Tests

`tests/engine/test_glmFittedSide.ts`:

- the coefficient rounded once from the counts;
- SE and Pearson χ² within a tight relative tolerance of the closed forms;
- equal to the complemented input;
- `#NUM!` for Codex's rows with groups near both edges (1E14 and 8E14 trials);
- the exact constant kept on a resolved failure side, and on a retry back onto the successes;
- `#NUM!` where the retry forms a mean by cancellation, near either edge, or loses its covariance through the
  inverse;
- the closed-form standard error on a retry back onto the successes;
- `#NUM!` for a retry with more than one column (near-equal groups at both x scales);
- `tailResolved` accepting 1 − μ at √ε and rejecting just below it;
- `tailResolved`, `predictorsResolved` and `complementedSide` unit cases.

Two of these fail on main.
