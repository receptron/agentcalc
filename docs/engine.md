# Using the engine

The package's entry points, and how to call the engine.

## Package exports

| Export                       | Description                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| `agentcalc`                  | The calculation engine (no runtime dependency)                                      |
| `agentcalc/custom-functions` | A workbook's own JavaScript functions, run in QuickJS                               |
| `agentcalc/internal/*`       | Every other engine module, for the spreadsheet plugin; not covered by semver        |

A host whose own guidance lists the functions a formula may call can check that list against the engine: `registeredFunctionsByCategory()` returns each category's function names, sorted, as [functions.md](functions.md) lists them, and `isRegisteredFunction(name)` tells whether a name is one of them, in any case. `describeFunction(name)` tells how one of them is called: its upper-case name, category, the bounds on its argument count (`maxArgs` is `null` when there is no upper bound; between the bounds a function may take its arguments in groups, as COUNTIFS and IFS take pairs) and a one-line description, or `undefined` for a name the list does not hold:

```ts
describeFunction("vlookup"); // { name: "VLOOKUP", category: "Lookup & Reference", minArgs: 3, maxArgs: 4, description: "Looks for a value in the leftmost column of a table, …" }
```

## Using the engine on its own

`agentcalc` is the calculation engine: no framework, no `node:` module and no runtime dependency, so it runs in a browser, a worker or plain Node. It calculates a workbook, formats a value with an Excel format code, cuts a formula into tokens, reads A1 addresses, lists the functions, and carries the types and error values those use.

```ts
import { calculateWorkbook, errorCodeOf, formatNumber, type SheetData } from "agentcalc";

const workbook: SheetData[] = [
  { name: "Data", data: [[{ v: 2 }], [{ v: 3 }], [{ v: "=SUM(A1:A2)" }]] },
  { name: "Summary", data: [[{ v: "=Data!A3*10" }, { v: "=1/0" }, { v: 0.25, f: "0.00%" }]] },
];

const [data, summary] = calculateWorkbook(workbook);
data.data[2][0]; // 5
summary.data[0][0]; // 50
errorCodeOf(summary.data[0][1]); // "#DIV/0!"
summary.data[0][2]; // "25.00%": a cell with a format code is answered as its display text
calculateWorkbook(workbook, { skipFormatting: true })[1].data[0][2]; // 0.25
formatNumber(1234.5, "#,##0.00"); // "1,234.50"
```

A cell is `{ v, f? }`: `v` a number, text, a logical or a formula starting with `=`, and `f` an optional Excel format code; a bare value or `null` works too. An error answers as a value of its own, read with `errorCodeOf` or `isSpreadsheetErrorValue`, never as text that spells it. `preferDDMMYYYY` and `monthFirstDates` set how date text is read; `prefersDayFirst(locale)` gives the first for a locale.

A workbook's own JavaScript functions sit behind their own entry, so the engine entry does not load QuickJS:

```ts
import { calculateWorkbook } from "agentcalc";
import { calculateWith, loadCustomFunctions } from "agentcalc/custom-functions";

const sheets = [{ name: "S", data: [[{ v: "=DOUBLE.IT(21)" }]], functions: [{ name: "DOUBLE.IT", params: ["x"], body: "return x * 2;" }] }];
const functions = await loadCustomFunctions(sheets);
const [sheet] = calculateWith(functions, () => calculateWorkbook(sheets)); // sheet.data[0][0] is 42
functions.dispose();
```

Import both entries the same way, both with `import` or both with `require`: each module format carries its own copy of the function registry, so functions loaded through one are not seen by a calculation through the other.

Every name these two entries publish, with its type, is recorded in [docs/engine.api.md](engine.api.md). A test fails when the surface changes and that file does not; after a deliberate change, `yarn api:report` rewrites it, and the change shows in review.
