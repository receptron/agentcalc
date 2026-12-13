import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isCalculationReply, isCalculationRequest, runCalculation } from "../src/calculation.ts";
import { calculateSheet } from "../src/tools/calculateSheet.ts";
import { evaluateFormula } from "../src/tools/evaluateFormula.ts";

describe("runCalculation", () => {
  it("answers what the tool's handler answers", () => {
    const input = { formula: "=SUM(A1:A2)", cells: { A1: 1, A2: 2 } };
    assert.deepEqual(runCalculation({ tool: "evaluate_formula", input }), { kind: "answer", answer: evaluateFormula(input) });
    const sheets = { sheets: [{ name: "S", cells: { A1: 2, B1: "=A1*3" } }] };
    assert.deepEqual(runCalculation({ tool: "calculate_sheet", input: sheets }), { kind: "answer", answer: calculateSheet(sheets) });
  });

  it("answers a ToolInputError as refused, with its message", () => {
    assert.deepEqual(runCalculation({ tool: "evaluate_formula", input: { formula: "=1", at: "$A$1" } }), {
      kind: "refused",
      message: '"$A$1" is not a plain A1 address such as B7 (no $, no sheet name)',
    });
  });
});

describe("isCalculationRequest and isCalculationReply", () => {
  it("accept what the pool and the worker send", () => {
    assert.ok(isCalculationRequest({ tool: "evaluate_formula", input: { formula: "=1" } }));
    assert.ok(isCalculationRequest({ tool: "calculate_sheet", input: { sheets: [] } }));
    [
      { kind: "answer", answer: 1 },
      { kind: "refused", message: "m" },
      { kind: "failure", message: "m" },
    ].forEach((reply) => assert.ok(isCalculationReply(reply)));
  });

  it("refuse anything else", () => {
    [null, 1, "x", {}, { tool: "list_functions", input: {} }, { tool: "evaluate_formula" }, { tool: "evaluate_formula", input: null }].forEach((message) =>
      assert.equal(isCalculationRequest(message), false, JSON.stringify(message)),
    );
    [null, {}, { kind: "other" }, { kind: "refused" }, { kind: "failure", message: 1 }].forEach((message) =>
      assert.equal(isCalculationReply(message), false, JSON.stringify(message)),
    );
  });
});
