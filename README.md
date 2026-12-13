# agentcalc

A spreadsheet calculation engine for the AI era. Give it a workbook as plain data, and it answers every formula the way Excel does, plus the analysis an agent reaches for: pandas-style tables, scipy and statsmodels statistics, time series, regression and optimisation.

- **Excel-compatible formulas.** Dynamic arrays and spills, LAMBDA and LET, structured and 3D references, defined names, Excel's error values and its number formats. Answers are checked against answers Excel recorded.
- **Analysis beyond Excel.** Functions such as `DESCRIBE`, `GROUPBY`, `PIVOTBY`, `CORRMATRIX`, `OLS`, `ARIMA` and `FFT`, each checked against the Python library it follows (pandas, scipy, statsmodels, numpy).
- **Plain TypeScript.** The main entry loads no dependency and no `node:` module, so it runs in Node, a browser or a worker.

It is the engine behind [`@gui-chat-plugin/spreadsheet`](https://github.com/receptron/GUIChatPluginSpreadsheet), and it is published on its own so that any spreadsheet project can use it.

## Install

```sh
yarn add agentcalc
# or: npm install agentcalc
```

Node 22 or later.

## Quick start

```js
// quickstart.mjs
import { calculateWorkbook, errorCodeOf, formatNumber } from "agentcalc";

const workbook = [
  { name: "Data", data: [[{ v: 2 }], [{ v: 3 }], [{ v: "=SUM(A1:A2)" }]] },
  { name: "Summary", data: [[{ v: "=Data!A3*10" }, { v: "=1/0" }, { v: 0.25, f: "0.00%" }]] },
];

const [data, summary] = calculateWorkbook(workbook);
console.log(data.data[2][0]); // 5
console.log(summary.data[0][0]); // 50
console.log(errorCodeOf(summary.data[0][1])); // #DIV/0!
console.log(summary.data[0][2]); // 25.00%
console.log(formatNumber(1234.5, "#,##0.00")); // 1,234.50
```

```sh
node quickstart.mjs
```

A cell is `{ v, f? }`: `v` is a number, a text, a logical or a formula starting with `=`, and `f` is an optional Excel format code. An error is a value of its own, read with `errorCodeOf` or `isSpreadsheetErrorValue`. CommonJS works too: `const { calculateWorkbook } = require("agentcalc");`.

To calculate one sheet of a workbook, pass it with the sheets its formulas read:

```js
import { calculateSheet } from "agentcalc";

const sheets = [
  { name: "T", data: [["=X!A1*2"]] },
  { name: "X", data: [[21]] },
];
console.log(calculateSheet(sheets[0], sheets).data); // [ [ 42 ] ]
```

A workbook can define its own functions in JavaScript. They run in QuickJS, behind their own entry so that the main entry does not load it:

```js
import { calculateWorkbook } from "agentcalc";
import { calculateWith, loadCustomFunctions } from "agentcalc/custom-functions";

const sheets = [{ name: "S", data: [[{ v: "=DOUBLE.IT(21)" }]], functions: [{ name: "DOUBLE.IT", params: ["x"], body: "return x * 2;" }] }];
const functions = await loadCustomFunctions(sheets);
const [sheet] = calculateWith(functions, () => calculateWorkbook(sheets)); // sheet.data[0][0] is 42
functions.dispose();
```

## Documentation

- [API reference](https://receptron.github.io/agentcalc/): every export of `agentcalc` and `agentcalc/custom-functions`, with examples, built from the source by `yarn docs`.
- [docs/engine.md](https://github.com/receptron/agentcalc/blob/main/docs/engine.md): the entry points and how to call the engine.
- [docs/functions.md](https://github.com/receptron/agentcalc/blob/main/docs/functions.md): every function a formula may call, by category, and how each reads its arguments.
- [docs/engine.api.md](https://github.com/receptron/agentcalc/blob/main/docs/engine.api.md): the public API, name by name, with types.
- [agentcalc-mcp](https://github.com/receptron/agentcalc/tree/main/mcp#readme): an MCP server that gives an LLM client these formulas over stdio.

## Stability

`agentcalc` follows semantic versioning for its two public entries, `agentcalc` and `agentcalc/custom-functions`. Every name they export is recorded with its type in [docs/engine.api.md](https://github.com/receptron/agentcalc/blob/main/docs/engine.api.md), and a test fails when the exported surface and that file disagree. A change to the file is a change to the contract, and shows in review: a removal or an incompatible change means a new major version.

`agentcalc/internal/*` exposes the engine's other modules for the spreadsheet plugin. Those modules are **not** covered by semantic versioning and can change in any release. Use them only with an exact version.

A formula's answer can change in a minor or patch release when it is brought closer to Excel's, or to the library a function follows. Each change is listed in [docs/ChangeLog.md](https://github.com/receptron/agentcalc/blob/main/docs/ChangeLog.md).

## Releases

Each version is tagged `vX.Y.Z` and has a [GitHub release](https://github.com/receptron/agentcalc/releases) with its ChangeLog section and the packed tarball. [RELEASING.md](https://github.com/receptron/agentcalc/blob/main/RELEASING.md) describes how a release is made.

## Development

```sh
yarn install
yarn build        # dist: ESM, CommonJS and declarations
yarn test         # the engine suite
yarn test:dist    # the built entries, imported by package name (after yarn build)
yarn api:report   # rewrite docs/engine.api.md after a deliberate API change
yarn docs         # the API reference in api-docs/; a missing doc comment fails it
```

The expected answers come from the software each function follows. The scripts under `tests/tools` write the reference fixtures from pandas, scipy, statsmodels and other Python libraries, and the Excel answers come from workbooks Excel itself calculated (see THIRD_PARTY_NOTICES).

## License

MIT. Code and test data taken from other projects are listed in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
