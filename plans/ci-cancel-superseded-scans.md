# ci: cancel superseded scan runs on a pull request

`ci.yaml` already cancels the runs of a pull request's earlier pushes. The four small workflows
(`dead-code-scan`, `duplication-scan`, `ever-better`, `secret-scan`) did not, so each push left its
jobs queued for the runners the whole organization shares.

Each now has a `concurrency` group keyed on the pull request number. Pushes to `main` and manual runs
fall back to the run id, so they are never cancelled or displaced: `secret-scan` is a gate, and every
commit on `main` keeps its result.
