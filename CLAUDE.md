# CLAUDE.md — agentcalc

## Gate

Run after every change, and judge each by its exit code (a command piped into `tail` always exits 0):

```sh
yarn format:check && yarn lint && yarn typecheck && yarn build && yarn test
```

- `yarn lint` covers `src` and `scripts`. The ever-better gate (`npx ever-better@1.1.0 check`, run by
  `.github/workflows/ever-better.yml`) lints the whole repository, `tests/` included, against the ceiling in
  `eslint-suppressions.json`.
- `mcp/` is its own package with its own `yarn.lock`, eslint config and scripts; run its gate from `mcp/`. Its eslint
  config carries the same rule tier as the root one, because the root gate lints `mcp/` through it.

## Tests

- Engine suites: `tests/**/test_*.ts`, run with `node:test` through `tsx`. A few suites use vitest.
- `yarn test:dist` checks the built package, so it needs `yarn build` first.
- Reference values come from the Python generators in `tests/tools/`; regenerate them rather than editing the numbers.

## Generated files — do not edit by hand

- `docs/engine.api.md`: `yarn api:report`.
- `eslint-suppressions.json`, `.ever-better/state.json`, `QUALITY.md`: written by ever-better. The ceiling only
  moves down, with `ever-better prune` after a fix. Never re-freeze, loosen a rule or add a disable comment to turn
  CI green.

## Rule exceptions

- `@typescript-eslint/no-floating-promises` treats `node:test`'s `describe` / `it` as safe: the runner awaits the
  promise they return.
