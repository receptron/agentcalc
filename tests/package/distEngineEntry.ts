// The built engine, imported by its package name in plain Node with no Vue, calculates a small workbook; the
// custom-functions entry and the internal modules share its function registry. Run after `yarn build`: `yarn test:dist`.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type * as EngineEntry from "../../src/engine/publicApi.ts";
import type * as CustomFunctionsEntry from "../../src/engine/publicCustomFunctions.ts";
import type * as FunctionListModule from "../../src/engine/functionList.ts";

// Held in variables: the built entries exist only after a build, which the type check does not wait for.
const ENGINE = "agentcalc";
const CUSTOM_FUNCTIONS = "agentcalc/custom-functions";

const esmEngine: typeof EngineEntry = await import(ENGINE);
const cjsEngine: typeof EngineEntry = createRequire(import.meta.url)(ENGINE);
const esmCustomFunctions: typeof CustomFunctionsEntry = await import(CUSTOM_FUNCTIONS);
const cjsCustomFunctions: typeof CustomFunctionsEntry = createRequire(import.meta.url)(CUSTOM_FUNCTIONS);

const VALUE_EXPORTS = [
  "SPREADSHEET_ERRORS",
  "calculateSheet",
  "calculateWorkbook",
  "describeFunction",
  "errorCodeOf",
  "formatNumber",
  "indexToColumn",
  "isRegisteredFunction",
  "isSpreadsheetErrorValue",
  "parseSingleCellRef",
  "prefersDayFirst",
  "registeredFunctionsByCategory",
  "tokenizeFormula",
];

const WORKBOOK = [
  { name: "Data", data: [[{ v: 2 }], [{ v: 3 }], [{ v: "=SUM(A1:A2)" }]] },
  { name: "Summary", data: [[{ v: "=Data!A3*10" }, { v: "=1/0" }, { v: 0.25, f: "0.00%" }]] },
];

for (const [format, engine] of [
  ["ESM", esmEngine],
  ["CommonJS", cjsEngine],
] as const) {
  describe(`the engine entry as ${format}`, () => {
    it("publishes the values docs/engine.api.md records, and no other", () => {
      assert.deepEqual(
        Object.keys(engine)
          .filter((name) => name !== "default" && name !== "__esModule")
          .toSorted(),
        VALUE_EXPORTS,
      );
    });

    it("calculates a workbook across sheets, with errors and display formats", () => {
      const [data, summary] = engine.calculateWorkbook(WORKBOOK);
      assert.equal(data?.data[2]?.[0], 5);
      assert.equal(summary?.data[0]?.[0], 50);
      assert.equal(engine.errorCodeOf(summary?.data[0]?.[1]), "#DIV/0!");
      assert.equal(summary?.data[0]?.[2], "25.00%");
      assert.equal(engine.calculateSheet(WORKBOOK[1] ?? WORKBOOK[0], WORKBOOK, { skipFormatting: true }).data[0]?.[2], 0.25);
    });

    it("formats values, reads formulas and addresses, and lists the functions", () => {
      assert.equal(engine.formatNumber(1234.5, "#,##0.00"), "1,234.50");
      assert.equal(engine.formatNumber(1 / 3, "General"), "0.333333333");
      assert.equal(
        engine
          .tokenizeFormula('=SUM(A1:B2, "x")')
          .map((token) => token.text)
          .join(""),
        '=SUM(A1:B2, "x")',
      );
      assert.deepEqual(engine.parseSingleCellRef("$B$3"), { row: 2, col: 1 });
      assert.equal(engine.indexToColumn(27), "AB");
      assert.ok(Object.values(engine.registeredFunctionsByCategory()).flat().includes("SUM"));
      assert.equal(engine.describeFunction("sum")?.name, "SUM");
      assert.equal(engine.isRegisteredFunction("vlookup"), true);
      assert.equal(engine.isRegisteredFunction("NO.SUCH.FUNCTION"), false);
      assert.ok(engine.SPREADSHEET_ERRORS.includes("#N/A"));
      assert.equal(engine.prefersDayFirst("en-GB"), true);
    });
  });
}

// Each format holds its own function registry, as any package built both ways does: a workbook's functions are
// callable in a calculation by the engine entry loaded the same way.
for (const [format, engine, customFunctions] of [
  ["ESM", esmEngine, esmCustomFunctions],
  ["CommonJS", cjsEngine, cjsCustomFunctions],
] as const) {
  describe(`the custom-functions entry as ${format}`, () => {
    it("makes a workbook's own function callable in the engine entry's calculation", async () => {
      const functions = await customFunctions.loadCustomFunctions([{ functions: [{ name: "DOUBLE.IT", params: ["x"], body: "return x * 2;" }] }]);
      try {
        assert.deepEqual(functions.problems, []);
        assert.deepEqual(Object.keys(functions), ["problems", "dispose"], "the handle carries nothing beyond its public face");
        const [sheet] = customFunctions.calculateWith(functions, () => engine.calculateWorkbook([{ name: "S", data: [[{ v: "=DOUBLE.IT(21)" }]] }]));
        assert.equal(sheet?.data[0]?.[0], 42);
      } finally {
        functions.dispose();
      }
    });

    it("reports a definition it cannot use, and refuses functions it did not load", async () => {
      const functions = await customFunctions.loadCustomFunctions([{ functions: [{ name: "SUM", params: [], body: "return 1;" }] }]);
      assert.equal(functions.problems.length, 1);
      assert.throws(() => customFunctions.calculateWith({ problems: [], dispose: () => undefined }, () => 0), TypeError);
      functions.dispose();
    });
  });
}

// `agentcalc/internal/<module>` is the same module file the entries load, so it shares their state.
const INTERNAL_FUNCTION_LIST = "agentcalc/internal/functionList";
const esmInternal: typeof FunctionListModule = await import(INTERNAL_FUNCTION_LIST);
const cjsInternal: typeof FunctionListModule = createRequire(import.meta.url)(INTERNAL_FUNCTION_LIST);

for (const [format, engine, internal] of [
  ["ESM", esmEngine, esmInternal],
  ["CommonJS", cjsEngine, cjsInternal],
] as const) {
  describe(`an internal module as ${format}`, () => {
    it("is the very module the engine entry loads", () => {
      assert.equal(internal.isRegisteredFunction, engine.isRegisteredFunction);
      assert.equal(internal.isRegisteredFunction("SUM"), true);
    });
  });
}
