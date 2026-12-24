# ci: run macOS daily instead of on every pull request and push

## Problem

GitHub's hosted macOS runners are short of capacity. The macOS jobs of `ci.yaml` waited long after the
others were done, and some were dropped without starting ("The job was not acquired by Runner of type
hosted even after multiple attempts"), which turned a run red although every job that ran was green.

## Change

- Pull requests and pushes to `main` run the engine suite and the MCP server on ubuntu and Windows.
- A new daily run, and a manual dispatch, run them on macOS as well.
- A failed or cancelled daily run opens an issue, or comments on the one already open
  (`report-scheduled-failure.yaml`, the same script as in mulmoterminal).

## Trade-offs

- A failure only macOS shows is found by the next daily run, after the merge. Run
  `gh workflow run ci.yaml --ref <branch>` before merging a change that depends on macOS.
- The daily run can lose a macOS job to the same shortage. It is then reported too, with the job listed
  as cancelled rather than failed.

## Verification

actionlint; a manual dispatch on the branch starts the macOS jobs and the pull request does not. The
issue report can only run on the schedule, so its first real failure is its first run here.
