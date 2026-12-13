# agentcalc-mcp

An [MCP](https://modelcontextprotocol.io) server for [agentcalc](https://github.com/receptron/agentcalc), the spreadsheet formula engine. It gives an LLM client Excel-compatible formulas, plus agentcalc's pandas-, scipy- and statsmodels-style analysis functions, over stdio.

## Install

Node 22 or later. No install is needed to run it:

```sh
npx -y agentcalc-mcp
```

The server speaks MCP on stdin and stdout, so a client starts it; run by hand it waits for a client.

### Claude Code

```sh
claude mcp add agentcalc -- npx -y agentcalc-mcp
```

### Claude Desktop

In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "agentcalc": {
      "command": "npx",
      "args": ["-y", "agentcalc-mcp"]
    }
  }
}
```

## Tools

A cell is a number, text, `true`/`false` or `null`; text starting with `=` is a formula. Cells are given by plain A1 address (`"B7"`, no `$`, no sheet name). In an answer, a computed error is `{ "error": "#DIV/0!" }`, so it never reads as text, and a blank is `null`.

| Tool | Input | Answer |
| --- | --- | --- |
| `evaluate_formula` | `formula`; optional context `cells` (one sheet) or `sheets`; optional `sheet` and `at` | `value` (a single value, or the rows of a spilled array), `at`, `sheet`, `spilled`, `truncated`, and the engine's `message` when the formula failed |
| `calculate_sheet` | `sheets`: each `{ name, cells }` | per sheet, every given cell's value and every spilled cell, and the engine's `errors` by cell; `truncated` |
| `list_functions` | optional `category` and `query` (part of a name), in any case | function names by category, and `total` |
| `describe_function` | `name` | its canonical name, `category`, `minArgs` and `maxArgs` (`null`: no upper bound), a one-line `description` and a link to its documentation; an unknown name is an error listing close names |

```jsonc
// evaluate_formula
{ "formula": "=SUM(A1:A3)", "cells": { "A1": 1, "A2": 2, "A3": 3 } }
// → { "sheet": "Sheet1", "at": "B4", "value": 6, "spilled": false, "truncated": false }

// calculate_sheet
{ "sheets": [{ "name": "Data", "cells": { "A1": 4, "B1": "=A1*A1", "C1": "=1/0" } }] }
// → { "sheets": [{ "name": "Data", "cells": { "A1": 4, "B1": 16, "C1": { "error": "#DIV/0!" } },
//      "errors": [{ "cell": "C1", "message": "Division by zero" }] }], "truncated": false }
```

`evaluate_formula` puts the formula in the cell one row below and one column right of its context (or at `at`), so `=SUM(A:A)` over a context in column A is not circular and a spill has room. `ROW()` and `COLUMN()` answer that cell.

`describe_function` answers agentcalc's own `describeFunction(name)`. The argument counts are bounds: between them a function may take its arguments in groups, as COUNTIFS and IFS take pairs. [functions.md](https://github.com/receptron/agentcalc/blob/main/docs/functions.md) describes every function.

### Limits

One call may give at most 16 sheets, 10,000 cells, rows 1 to 10,000 and columns A to ALL; each row counts as wide as its last given cell, and these widths may sum to at most 1,000,000 (so place cells near A1). A formula is at most 8,192 characters, a text 32,767 and a sheet name 31, as in Excel. Every given cell is answered; spilled cells are answered until the answer holds 10,000 cells, and past that it is cut and `truncated` is `true`. A context for `evaluate_formula` may hold 10,000 cells besides the formula. A call outside these is answered as a tool error saying what to change.

`evaluate_formula` and `calculate_sheet` calculate in a worker thread. One that runs longer than 20 seconds, or needs more than 2 GB of JavaScript heap, is stopped and answered as a tool error, and the server goes on answering other calls. At most 4 calculations run at once; a further call waits its turn, and its 20 seconds start when it does. The time counts from when the worker takes the call, so loading a fresh worker (about a second, on the first call) is not counted against it.

Not offered: a workbook's own JavaScript functions (`agentcalc/custom-functions`), cell formats, tables, defined names and pivots.

## Development

```sh
cd mcp
yarn install
yarn build        # dist/
yarn test         # the handlers, and the built server over stdio (after yarn build)
yarn typecheck && yarn lint && yarn format:check
```

## License

MIT
