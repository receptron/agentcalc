import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeFunction as describeAgentcalcFunction, registeredFunctionsByCategory } from "agentcalc";
import { describeFunctionInput, listFunctionsInput } from "../src/schemas.ts";
import { ToolInputError } from "../src/toolInputError.ts";
import { describeFunction, FUNCTIONS_DOCUMENTATION_URL } from "../src/tools/describeFunction.ts";
import { listFunctions } from "../src/tools/listFunctions.ts";

const everyName = Object.values(registeredFunctionsByCategory()).flat();

describe("listFunctions", () => {
  it("lists every function agentcalc publishes when unfiltered", () => {
    const answer = listFunctions({});
    assert.deepEqual(answer.categories, registeredFunctionsByCategory());
    assert.equal(answer.total, everyName.length);
  });

  it("filters by category in any case, and by part of a name", () => {
    const statistical = listFunctions({ category: "statistical" });
    assert.deepEqual(Object.keys(statistical.categories), ["Statistical"]);
    assert.ok(statistical.categories["Statistical"]?.includes("STDEV.S"));
    const lookups = listFunctions({ query: "lookup" });
    assert.ok(
      Object.values(lookups.categories)
        .flat()
        .every((name) => name.includes("LOOKUP")),
    );
    assert.ok(Object.values(lookups.categories).flat().includes("XLOOKUP"));
  });

  it("answers no match as an empty list, and refuses an unknown category", () => {
    assert.deepEqual(listFunctions({ query: "NO SUCH" }), { total: 0, categories: {} });
    assert.throws(
      () => listFunctions({ category: "Astrology" }),
      (error) => error instanceof ToolInputError && /the categories are/.test(error.message),
    );
  });

  it("leaves wrong types to the schema", () => {
    [{ category: 1 }, { query: "x".repeat(65) }].forEach((input) => assert.equal(listFunctionsInput.safeParse(input).success, false));
  });
});

describe("describeFunction", () => {
  it("answers every listed function with its category", () => {
    Object.entries(registeredFunctionsByCategory()).forEach(([category, names]) =>
      names.forEach((name) => assert.equal(describeFunction({ name }).category, category)),
    );
  });

  it("answers agentcalc's own description, argument counts included", () => {
    const { documentation, ...described } = describeFunction({ name: "vlookup" });
    assert.deepEqual(described, describeAgentcalcFunction("VLOOKUP"));
    assert.deepEqual([described.minArgs, described.maxArgs], [3, 4]);
    assert.ok(described.description.length > 0);
    assert.ok(documentation.startsWith(FUNCTIONS_DOCUMENTATION_URL));
  });

  it("refuses the engine's internal helpers as unknown", () => {
    assert.throws(
      () => describeFunction({ name: "LET.VALUE" }),
      (error) => error instanceof ToolInputError,
    );
  });

  it("reads a name in any case and links its category's heading", () => {
    assert.deepEqual(describeFunction({ name: " xlookup " }).documentation, `${FUNCTIONS_DOCUMENTATION_URL}#lookup--reference`);
    assert.equal(describeFunction({ name: "networkdays" }).documentation, `${FUNCTIONS_DOCUMENTATION_URL}#date--time`);
  });

  it("refuses an unknown name with close names", () => {
    assert.throws(
      () => describeFunction({ name: "VLOOKUPP" }),
      (error) => error instanceof ToolInputError && /Close names: .*VLOOKUP/.test(error.message),
    );
    assert.throws(
      () => describeFunction({ name: "QQQQ" }),
      (error) => error instanceof ToolInputError && /list_functions/.test(error.message),
    );
  });

  it("leaves wrong types to the schema", () => {
    [{}, { name: "" }, { name: 3 }].forEach((input) => assert.equal(describeFunctionInput.safeParse(input).success, false));
  });
});
