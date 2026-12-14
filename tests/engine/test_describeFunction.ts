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
const callWith = (name: string, count: number): { answer: unknown; isError: boolean; countRefused: boolean } => {
  const formula = `=${name}(${Array.from({ length: count }, () => "1").join(",")})`;
  const [sheet] = calculateWorkbook([{ name: "S", data: [[formula]] }], { skipFormatting: true });
  return {
    answer: sheet?.data[0]?.[0],
    isError: isSpreadsheetErrorValue(sheet?.data[0]?.[0]),
    countRefused: (sheet?.errors ?? []).some(({ error }) => /requires at least|accepts at most/.test(error)),
  };
};

// These answer a reference and check their count where they resolve it: a wrong count answers #VALUE! without the count message.
const COUNT_CHECKED_BY_THE_FUNCTION = new Set(["ANCHORARRAY", "INDIRECT", "OFFSET", "TRIMRANGE"]);
// A function with no upper bound must still take this many arguments past its lower one.
const ARGUMENTS_BEYOND_ANY_BOUND = 40;

const assertCountRefused = (name: string, count: number): void => {
  const { isError, countRefused } = callWith(name, count);
  const refused = COUNT_CHECKED_BY_THE_FUNCTION.has(name) ? isError : countRefused;
  assert.ok(refused, `${name} with ${count} arguments is not refused for its count`);
};

/** Past its maximum, a function answers what its definition says (LAMBDA's #VALUE!), else the formula is refused. */
const assertBeyondMostRefused = (name: string, count: number): void => {
  const beyond = functionRegistry.get(name)?.beyondMostArguments;
  if (beyond === undefined) assertCountRefused(name, count);
  else assert.equal(callWith(name, count).answer, beyond, `${name} with ${count} arguments`);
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
    assert.equal(describedOrFail("COUNTIFS").maxArgs, 254, "the last whole pair");
    assert.equal(describedOrFail("LAMBDA").maxArgs, 254, "253 parameters and the calculation");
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

  it("gives the argument counts the evaluator enforces", () => {
    listed.forEach(({ name }) => {
      const { minArgs, maxArgs } = describedOrFail(name);
      if (minArgs > 0) assertCountRefused(name, minArgs - 1);
      assert.equal(callWith(name, minArgs).countRefused, false, `${name} with ${minArgs} arguments`);
      const most = maxArgs ?? minArgs + ARGUMENTS_BEYOND_ANY_BOUND;
      assert.equal(callWith(name, most).countRefused, false, `${name} with ${most} arguments`);
      if (maxArgs !== null) assertBeyondMostRefused(name, maxArgs + 1);
    });
  });
});
