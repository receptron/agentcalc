# feat: public `describeFunction(name)`

Issue: #7

## Goal

A host can ask how one function is called (category, argument counts, description) through the public entry, without `agentcalc/internal/*`. The MCP server's `describe_function` tool is the first user.

## API (root entry, additive: 1.1.0)

```ts
interface FunctionDescription {
  name: string; // canonical, upper case
  category: string; // as registeredFunctionsByCategory() files it
  minArgs: number; // 0 when the registry sets none
  maxArgs: number | null; // null: any number
  description: string;
}
function describeFunction(name: string): FunctionDescription | undefined;
```

- Read in any case. It describes exactly the functions `registeredFunctionsByCategory()` lists: an unknown name, an internal helper (`internal: true`) or a workbook's own JavaScript function answers `undefined`.
- `minArgs` / `maxArgs` are what the evaluator enforces before the handler runs (`minArgs ?? 0`, `maxArgs ?? ∞`, as `takesArgumentCount` reads them), so a caller can trust them.
- `category` uses the same fallback as the list (`"Other"` when a definition has none).
- A fresh object per call, so a caller cannot change the registry through it.

## Where

`src/engine/functionList.ts`, beside `registeredFunctionsByCategory` and `isRegisteredFunction`, exported from `publicApi.ts`. TSDoc on the function, the interface and every field (#2's TypeDoc validation will require it).

## Tests

- `tests/engine/test_describeFunction.ts`: every listed name is described, with the list's category; case; unknown, empty and internal names; a workbook's own function while it is loaded; and, for every function, a call with `minArgs - 1` arguments and one with `maxArgs + 1` are refused by the engine while `minArgs` is accepted past the count check.
- `tests/package/distEngineEntry.ts`: the new value export, from ESM and CommonJS.
- `docs/engine.api.md` regenerated with `yarn api:report`.

## Then (separate PRs)

1. Release 1.1.0: version and ChangeLog (RELEASING.md), tagged and published by hand.
2. `agentcalc-mcp`: `describe_function` answers from `describeFunction`, pinning `agentcalc@1.1.0`; merged only once 1.1.0 is on npm.
