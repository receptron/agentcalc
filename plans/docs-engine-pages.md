# The engine's pages live here (receptron/GUIChatPluginSpreadsheet#1582, part 2)

Part of receptron/GUIChatPluginSpreadsheet#1582. Part 1 split the plugin's README into `docs/` pages. The engine
split (#1554) then brought `README.md`, `docs/engine.md`, `docs/functions.md` and `docs/engine.api.md` here. Part 2
makes this repository the one place that describes the engine, and leaves the plugin describing only the plugin.

## Audit

What is here today:

- `README.md`: what the engine is, install, a quick start, a custom-functions example, links, the stability promise,
  releases and development commands.
- `docs/engine.md`: the package exports, `describeFunction`, and the same quick start and custom-functions example as
  README, with a few more lines.
- `docs/functions.md`: every function by category (checked against the registry by `tests/engine/test_functionsDoc.ts`),
  then the analysis sections.
- `docs/engine.api.md`: the generated API report. The API reference site is built from the source by `yarn docs`.

What is wrong:

- **Two copies.** README and `docs/engine.md` hold the same two examples. One of them will drift.
- **The plugin still speaks in `docs/functions.md`.** It says "a sheet in a `presentSpreadsheet` call", that "the
  reply lists" refused tables and names, that `explain`, `dependents` and `precedents` follow names, that "the
  download" writes SPARKLINE as blank, and that "the agent and the page" see the same random numbers. Those are the
  plugin's tool, reply, export and view. The engine-side facts behind them (a refused table or name answers `#NAME?`,
  the sparkline comes back in `sparklines`) stay, said in the engine's terms.
- **Engine behaviour documented only in the plugin.** The plugin's `docs/workbook-features.md` holds the rules of a
  workbook's own functions (QuickJS limits, no regular expressions, how arguments arrive, what a return becomes,
  `problems`), circular references and iterative calculation (`circularLoops`, `iteration`), and GETPIVOTDATA. All of
  that is what `agentcalc` and `agentcalc/custom-functions` do, with or without the plugin.

## The split

- Here: engine behaviour, the function reference, the engine API.
- In the plugin: the card, edit ops, import and export, the tool schema and its reply, and the workbook features as
  the tool takes them. The plugin links here for anything the engine decides.

## Changes

- `README.md` keeps the quick start; the custom-functions example leaves it for `docs/engine.md`, which already holds
  it, and README links there.
- `docs/engine.md`:
  - "Calculating a workbook" points to README's quick start and keeps only what README does not say (formatting,
    `skipFormatting`, date order).
  - "Circular references and iterative calculation" and "A workbook's own functions" take the rules from the plugin's
    page, said for a caller of `calculateWorkbook` rather than for the tool's reply.
- `docs/functions.md`: the plugin's sentences above are reworded for the engine. GETPIVOTDATA's paragraph comes here,
  under Lookup & Reference, written without backticks around the name so the documented-functions test still sees
  one entry for it.

No code changes, no version bump. `test_functionsDoc` reads the same page and section.

## Checks

- Every fact moved or reworded is checked against the source (`customFunctions.ts`, `customFunctionSpecs.ts`,
  `iterationSettings.ts`, `tables.ts`, the calculated sheet's fields) or by running the engine.
- The README and `docs/engine.md` snippets are run against the built package.
- A link check over README and `docs/` (relative links and anchors).
- `yarn format`, `yarn lint`, `yarn build`, `yarn typecheck`, `yarn test`, `yarn test:dist`, `yarn docs`.
