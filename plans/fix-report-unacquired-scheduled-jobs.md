# Report a scheduled run whose jobs never got a runner (#706)

## Problem

`report-failure` ran on `(failure() || cancelled()) && github.event_name == 'schedule'`. When GitHub has no macOS
runner, it cancels the job without starting it. The first daily run (51689611406) ended `failure` for that reason, but
the report job was skipped and no issue was filed: neither function came out true. mulmoterminal had the same
defect and fixed it (receptron/mulmoterminal#4334); this is that fix.

## Change

- `ci.yaml`: the report job runs on every scheduled run (`always()`).
- `report-scheduled-failure.yaml` decides from the run's own job list. Every job that is not `success` or `skipped`
  is reported; when there is none, nothing is filed.

## Key decisions

- What is fine is listed, not what is bad, so an outcome nobody thought of is reported.
- A run cancelled after all its jobs passed is no longer reported: nothing was left untested.
- The runner shortage itself is not addressed.

## Verification

- `tests/workflows/test_scheduledFailureReport.ts` runs the workflow's script with a fake `gh`, and checks that each
  scheduled workflow calls it after all its other jobs. It fails with either workflow file as it was before.
- The script against the real run above and a green one, with only the writing `gh` calls replaced.
- Not exercised: a real scheduled run, which happens only on the default branch.
