# Using the engine

The package's entry points, and the calculation engine used without the plugin.

## Package Exports

| Export                                                 | Description                                           |
| ------------------------------------------------------ | ----------------------------------------------------- |
| `@gui-chat-plugin/spreadsheet`                         | Core (framework-agnostic)                             |
| `@gui-chat-plugin/spreadsheet/core`                    | The same core, by its own path                        |
| `@gui-chat-plugin/spreadsheet/vue`                     | Vue implementation with UI components                 |
| `@gui-chat-plugin/spreadsheet/engine`                  | The calculation engine alone (no Vue, no dependency)  |
| `@gui-chat-plugin/spreadsheet/engine/custom-functions` | A workbook's own JavaScript functions, run in QuickJS |
| `@gui-chat-plugin/spreadsheet/style.css`               | Tailwind CSS styles                                   |

A host whose own guidance lists the functions a formula may call can check that list against the engine: `registeredFunctionsByCategory()` (from `./core`) returns each category's function names, sorted, as below, and `isRegisteredFunction(name)` tells whether a name is one of them, in any case.

## Using the engine on its own

`@gui-chat-plugin/spreadsheet/engine` is the calculation engine without the plugin: no Vue, no `gui-chat-protocol`, no `node:` module and no runtime dependency, so it runs in a browser, a worker or plain Node. It calculates a workbook, formats a value with an Excel format code, cuts a formula into tokens, reads A1 addresses, lists the functions, and carries the types and error values those use.

```ts
import { calculateWorkbook, errorCodeOf, formatNumber, type SheetData } from "@gui-chat-plugin/spreadsheet/engine";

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
import { calculateWorkbook } from "@gui-chat-plugin/spreadsheet/engine";
import { calculateWith, loadCustomFunctions } from "@gui-chat-plugin/spreadsheet/engine/custom-functions";

const sheets = [{ name: "S", data: [[{ v: "=DOUBLE.IT(21)" }]], functions: [{ name: "DOUBLE.IT", params: ["x"], body: "return x * 2;" }] }];
const functions = await loadCustomFunctions(sheets);
const [sheet] = calculateWith(functions, () => calculateWorkbook(sheets)); // sheet.data[0][0] is 42
functions.dispose();
```

Import both entries the same way, both with `import` or both with `require`: each module format carries its own copy of the function registry, so functions loaded through one are not seen by a calculation through the other.

Every name these two entries publish, with its type, is recorded in [docs/engine.api.md](engine.api.md). A test fails when the surface changes and that file does not; after a deliberate change, `yarn api:report` rewrites it, and the change shows in review.
