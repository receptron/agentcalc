# feat: MCP server (`agentcalc-mcp`)

Issue: #3

## Goal

An LLM client uses agentcalc through MCP: `npx agentcalc-mcp` runs a stdio MCP server whose tools evaluate formulas, calculate sheets and look up the function list.

## Package

- `mcp/` is a package of its own (`package.json`, `yarn.lock`, `tsconfig`, eslint config), published as `agentcalc-mcp`. The library gains no runtime dependency on the MCP SDK.
- Dependencies: `agentcalc` at an exact version, `@modelcontextprotocol/sdk`, `zod`.
- `bin`: `agentcalc-mcp` → `dist/main.js`, which connects the server to a `StdioServerTransport`.
- Only the public entry `agentcalc` is imported. Nothing from `agentcalc/internal/*`.

## Tools

| Tool | Input | Answer |
| --- | --- | --- |
| `evaluate_formula` | `formula`, and either `cells` (one sheet) or `sheets`; optional `sheet` and `at` | the formula's value, or the 2-D array it spills, plus the engine's message when it failed |
| `calculate_sheet` | `sheets`: each a name and its cells by A1 address | each given cell's value, every spilled cell, and the engine's errors by address |
| `list_functions` | optional `category` and `query` | function names by category, and the total |
| `describe_function` | `name` | its canonical name, category and documentation link; unknown names get close matches |

A cell is a number, text, a logical or `null`; text starting with `=` is a formula. A computed error is `{ "error": "#DIV/0!" }`, so it never reads as text. A blank is `null`.

The formula in `evaluate_formula` is placed in the cell one row below and one column right of the context's used area (or at `at`), so a whole-row or whole-column reference into the context is not circular and a spill has room.

## Limits (named constants in `mcp/src/limits.ts`)

Formula length (Excel's 8,192), text length (Excel's 32,767), sheet name length (Excel's 31), sheets, input cells, rows, columns, answered cells (a large spill is cut and flagged `truncated`), and the length of a function-name query.

## Errors

Schema failures are answered by the SDK as tool errors. The handlers throw `ToolInputError` for what a schema cannot say (an address that is not A1, a duplicate sheet, a limit passed, an unknown category or function); the server answers it as `isError: true` with the message.

## Gap in the public API

The registry holds `minArgs`, `maxArgs` and `description` for many functions, but the public API exposes only `registeredFunctionsByCategory()` and `isRegisteredFunction()`. `describe_function` answers the category and a link to `docs/functions.md`; a public read of that metadata would let it answer arity and a description. Reported on #3, not worked around.

## Out of scope

Custom functions (LLM-written JavaScript), cell formats, tables, names, pivots, and a time limit on one calculation.

## Tests (node:test, run by Node's own type stripping)

- Each handler as a pure function, normal and abnormal inputs.
- Ground truth: answers equal calling `calculateWorkbook` directly on the same workbook, plus hand-checked results.
- End-to-end: the built `dist/main.js` spawned over stdio with the SDK client, listing tools and calling each.

## CI

A `mcp` job in `ci.yaml` on the existing OS matrix: install with a frozen lockfile, typecheck, lint, format check, build and test. Top-level `permissions: contents: read` and `persist-credentials: false` as the rest of the workflow.

## Docs

`mcp/README.md` (install, Claude Desktop and Claude Code config, the tools) and one link from the main README.
