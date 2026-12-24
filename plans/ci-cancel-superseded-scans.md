# ci: cancel superseded scan runs on a pull request

`ci.yaml` already cancels the runs of a pull request's earlier pushes. `dead-code-scan`,
`duplication-scan` and `ever-better` did not, so each push left more jobs waiting for the runners the
whole organization shares.

Each of the three now has a `concurrency` group per pull request, for the first attempt of a run.
Pushes to `main`, manual runs and re-runs are grouped by run id, so these groups never cancel them, and
re-running an old commit's run does not cancel the newest one.

`secret-scan` is left as it was. A run cancelled before it scanned, followed by a force-push that drops
the commit, would leave a leaked key unreported.
