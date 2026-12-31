# Using the engine

The package's entry points, how to call the engine, and the parts of a calculation that are not a function.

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

The README's [quick start](https://github.com/receptron/agentcalc#quick-start) calculates a workbook with `calculateWorkbook` and one sheet with `calculateSheet`. A cell is `{ v, f? }`: `v` a number, text, a logical or a formula starting with `=`, and `f` an optional Excel format code; a bare value or `null` works too. An error comes back as its code (`"#DIV/0!"`), and the calculated sheet's `errorPositions` lists the cells that hold one, so text typed as `#DIV/0!` is told apart. With `skipFormatting` an error is a value of its own, which `isSpreadsheetErrorValue` recognises; `errorCodeOf` reads the code in either case.

A cell with a format code is answered as the text the format shows (a logical, and a number in General, stay as they are). `skipFormatting` answers the value as calculated instead, so a date stays a serial number:

```ts
import { calculateWorkbook } from "agentcalc";

const workbook = [{ name: "S", data: [[{ v: 0.25, f: "0.00%" }]] }];
calculateWorkbook(workbook)[0].data[0][0]; // "25.00%"
calculateWorkbook(workbook, { skipFormatting: true })[0].data[0][0]; // 0.25
```

`preferDDMMYYYY` and `monthFirstDates` set how date text is read, for the calculation or for one sheet that carries them; `prefersDayFirst(locale)` gives the first for a locale.

Besides its cells, a sheet may carry `tables` and `names` ([Tables and structured references](functions.md#tables-and-structured-references), [Defined names](functions.md#defined-names)), `pivots` (each placed at its anchor cell before the sheet is calculated when that cell is free, and read by GETPIVOTDATA), `dataTables` (Excel's what-if data tables, their results filled in before the sheet is calculated), `arrayFormulas` (formulas entered with Ctrl+Shift+Enter, each the range its top-left cell's answer fills) and `iterativeCalculation` (below). Every field is in the [API reference](https://receptron.github.io/agentcalc/).

## Circular references and iterative calculation

A circular reference (cells that read each other round in a loop, a cell reading itself, a range holding its own cell, or a loop through `INDIRECT` or `OFFSET` or other sheets) shows `#REF!` in every cell of the loop, as Google Sheets does, and a cell reading one takes the error. The calculated sheet's `circularLoops` lists each loop's cells:

```ts
import { calculateWorkbook, errorCodeOf } from "agentcalc";

const [sheet] = calculateWorkbook([{ name: "C", data: [[{ v: "=B1" }, { v: "=A1" }]] }]);
sheet.data[0].map(errorCodeOf); // [ "#REF!", "#REF!" ]
sheet.circularLoops; // [ [ { sheet: "C", row: 0, col: 0 }, { sheet: "C", row: 0, col: 1 } ] ]
```

Iterative calculation, Excel's "Enable iterative calculation", is for a model that is circular on purpose (interest on an average balance). A sheet's `iterativeCalculation: { enabled: true, maxIterations: 100, maxChange: 0.001 }` turns it on; the first sheet holding one sets it for the workbook, and a count or change left out, or out of Excel's range, takes Excel's default. The circular references are then calculated together, pass after pass, until no loop cell changes by more than `maxChange` in a pass, and never more than `maxIterations` passes. A pass goes sheet by sheet in workbook order, as Microsoft documents, and each sheet's loop cells row by row, left to right. A loop cell reads the value a cell before it got in this pass, and the value a cell after it got in the last pass (0 at the start): with `=B1+1` in A1 and `=A1*10` in B1, one pass gives 1 and 10. The calculated sheet's `iteration` says whether the loops converged and in how many iterations.

## Draws in cells a formula reads

A cell another formula reads is calculated once in a calculation, but where its draws (`RAND`, `RANDBETWEEN`, `RANDARRAY`) fall among the reading formula's own draws is not fixed. Cells are calculated in sheet order, and a cell a formula needs before its turn is calculated when the formula first needs its value, which may be ahead of where the formula writes it: with A3 `=IF(RAND()<0.5,7,8)` and the formula in C1, `=SUM(RAND(),A1:IFERROR(A3,A3))` decides the `IFERROR`, and so calculates A3, before its own `RAND()`, where `=SUM(RAND(),A1:A3)` reads A3 after it. Written below A3, both read A3 first. Excel calculates a cell's precedents before the cell itself. Where a call answers as its `LET` form or as the reference written in its place, the order between a formula's draws and those of the cells it reads is outside that, and so is what depends on it: the two forms may deal the draws to the cells in different orders and answer differently, or, where a cell's draw decides whether it draws again, draw a different number of times.

## A workbook's own functions

A workbook can define functions of its own, for an analysis no built-in function does. Each sheet may carry a `functions` list, and a function defined on any sheet is callable from every sheet of that workbook. They sit behind their own entry, so the engine entry does not load QuickJS:

```ts
import { calculateWorkbook } from "agentcalc";
import { calculateWith, loadCustomFunctions } from "agentcalc/custom-functions";

const sheets = [{ name: "S", data: [[{ v: "=DOUBLE.IT(21)" }]], functions: [{ name: "DOUBLE.IT", params: ["x"], body: "return x * 2;" }] }];
const functions = await loadCustomFunctions(sheets);
const [sheet] = calculateWith(functions, () => calculateWorkbook(sheets)); // sheet.data[0][0] is 42
functions.dispose();
```

- A function body is JavaScript, run in [QuickJS](https://github.com/justjake/quickjs-emscripten) (WebAssembly) with no DOM, network, file system or timers, at most 50 ms per call, 2 s per calculation and 16 MB of memory. A body is at most 20,000 characters. Each function has a global scope of its own.
- A function body has no regular expressions: compiling a pattern is work no time limit can stop. A body that holds a literal (`/^a+$/`) does not load, and one that builds a pattern while it runs (`new RegExp(...)`, `'text'.match('b')`, `.search`, `.matchAll`) shows `#VALUE!`. String methods that take plain text (`split(',')`, `replace('x', 'y')`, `replaceAll`, `indexOf`, `includes`) still work, and a formula has `REGEXTEST`, `REGEXEXTRACT` and `REGEXREPLACE`.
- A range argument arrives as rows of cells (an array of arrays, a blank cell as `null`); a single cell and any other argument as its value. An empty text, in a range or alone, arrives as `null` too. A whole column or row (`A:A`, `2:2`) arrives as the range it covers in its sheet's data (in a formula with several, as far as the tallest or widest of their sheets). An argument that is an error is passed on without calling the function, and one of more than 100,000 cells is `#VALUE!` without calling it.
- Return a number, text or `true`/`false`, or a table: an array of rows (`[[1, 2], [3, 4]]`), which spills like any table. A flat array is one column, and short rows are filled with `#N/A`. A time-out or a non-finite number shows `#NUM!`; a thrown error, whatever its message, an empty text, an empty array or any other return value shows `#VALUE!`. In a table, `null` or `undefined` is a blank cell and any other value that is not a number, text or a logical is a `#VALUE!` cell.
- A name is letters and digits, starting with a letter, parts joined by dots (`MOVING.AVG`), and cannot be a built-in function's. The definitions that cannot be used are in the loaded set's `problems`, each with its reason; an entry not shaped like a definition (no `body`, say) is skipped without one.
- Each workbook's functions get a QuickJS instance of their own, so a failure in one (an abort while freeing a runtime that ran out of time) cannot affect another. `dispose()` frees it.
- QuickJS loads only for a workbook that defines functions: `loadCustomFunctions` loads it, and a calculation run inside `calculateWith` uses the set it loaded.

Import both entries the same way, both with `import` or both with `require`: each module format carries its own copy of the function registry, so functions loaded through one are not seen by a calculation through the other.

## The API report

Every name these two entries publish, with its type, is recorded in [docs/engine.api.md](engine.api.md). A test fails when the surface changes and that file does not; after a deliberate change, `yarn api:report` rewrites it, and the change shows in review.
