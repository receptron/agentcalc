// describeFunction answers what the evaluator enforces, for exactly the functions the published list holds.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook } from "../../src/engine/calculator.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { describeFunction, registeredFunctionsByCategory, type FunctionDescription } from "../../src/engine/functionList.ts";
import { calculateWith, loadCustomFunctions } from "../../src/engine/publicCustomFunctions.ts";
import { functionRegistry } from "../../src/engine/functions/index.ts";

const listed = Object.entries(registeredFunctionsByCategory()).flatMap(([category, names]) => names.map((name) => ({ category, name })));

const describedOrFail = (name: string): FunctionDescription => {
  const description = describeFunction(name);
  assert.ok(description !== undefined, `${name} is listed but not described`);
  return description;
};

/** `=name(1, …)` with `count` arguments: its answer, and whether the engine refused it for its argument count. */
const callWith = (name: string, count: number): { isError: boolean; countRefused: boolean } => {
  const formula = `=${name}(${Array.from({ length: count }, () => "1").join(",")})`;
  const [sheet] = calculateWorkbook([{ name: "S", data: [[formula]] }], { skipFormatting: true });
  return {
    isError: isSpreadsheetErrorValue(sheet?.data[0]?.[0]),
    countRefused: (sheet?.errors ?? []).some(({ error }) => /requires at least|accepts at most/.test(error)),
  };
};

describe("describeFunction", () => {
  it("describes every listed function, under the list's category, with a description", () => {
    listed.forEach(({ category, name }) => {
      const description = describedOrFail(name);
      assert.equal(description.name, name);
      assert.equal(description.category, category);
      assert.ok(description.description.length > 0, `${name} has no description`);
      assert.ok(description.maxArgs === null || description.maxArgs >= description.minArgs, name);
    });
  });

  it("reads a name in any case, and answers a fresh object each time", () => {
    assert.deepEqual(describeFunction("vLookUp"), describeFunction("VLOOKUP"));
    assert.deepEqual(
      { ...describedOrFail("VLOOKUP"), description: "" },
      { name: "VLOOKUP", category: "Lookup & Reference", minArgs: 3, maxArgs: 4, description: "" },
    );
    assert.notEqual(describeFunction("SUM"), describeFunction("SUM"));
  });

  it("answers undefined for unknown, empty and internal names", () => {
    ["", "NOPE", "SUM ", " SUM", "SUM()", "_xlfn.SUM"].forEach((name) => assert.equal(describeFunction(name), undefined, JSON.stringify(name)));
    const internal = functionRegistry.getAllFunctions().filter((definition) => definition.internal === true);
    assert.ok(internal.length > 0);
    internal.forEach(({ name }) => assert.equal(describeFunction(name), undefined, name));
  });

  it("answers undefined for a workbook's own function, even while it is loaded", async () => {
    const sheets = [{ name: "S", data: [[{ v: "=DOUBLE.IT(21)" }]], functions: [{ name: "DOUBLE.IT", params: ["x"], body: "return x * 2;" }] }];
    const functions = await loadCustomFunctions(sheets);
    try {
      const [answer, described] = calculateWith(functions, () => [calculateWorkbook(sheets)[0]?.data[0]?.[0], describeFunction("DOUBLE.IT")]);
      assert.equal(answer, 42);
      assert.equal(described, undefined);
    } finally {
      functions.dispose();
    }
  });

  // A few functions that answer a reference (OFFSET, INDIRECT) check their count elsewhere, so the test asks for an error, not the message.
  it("gives the argument counts the evaluator enforces", () => {
    listed.forEach(({ name }) => {
      const { minArgs, maxArgs } = describedOrFail(name);
      if (minArgs > 0) assert.ok(callWith(name, minArgs - 1).isError, `${name} with ${minArgs - 1} arguments`);
      assert.equal(callWith(name, minArgs).countRefused, false, `${name} with ${minArgs} arguments`);
      if (maxArgs !== null) assert.ok(callWith(name, maxArgs + 1).isError, `${name} with ${maxArgs + 1} arguments`);
    });
  });
});
