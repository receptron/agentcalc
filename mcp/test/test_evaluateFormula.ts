import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexToColumn } from "agentcalc";
import { MAX_INPUT_CELLS, MAX_OUTPUT_CELLS } from "../src/limits.ts";
import { evaluateFormulaInput, type SheetInput } from "../src/schemas.ts";
import { ToolInputError } from "../src/toolInputError.ts";
import { evaluateFormula } from "../src/tools/evaluateFormula.ts";
import { directValue } from "./directEngine.ts";

describe("evaluateFormula: answers", () => {
  it("evaluates a formula without context, with or without its =", () => {
    assert.deepEqual(evaluateFormula({ formula: "=1+2" }), { sheet: "Sheet1", at: "A1", value: 3, spilled: false, truncated: false });
    assert.equal(evaluateFormula({ formula: "2^10" }).value, 1024);
    assert.equal(evaluateFormula({ formula: '=UPPER("abc")' }).value, "ABC");
  });

  it("places the formula below and right of the context, so a whole-column reference is not circular", () => {
    const answer = evaluateFormula({ formula: "=SUM(A:A)", cells: { A1: 1, A2: 2, B1: 10 } });
    assert.equal(answer.at, "C3");
    assert.equal(answer.value, 3);
  });

  it("answers the same as agentcalc called directly with the formula in that cell", () => {
    const answer = evaluateFormula({ formula: "=STDEV.S(A1:A4)", cells: { A1: 2, A2: 4, A3: 4, A4: 5 } });
    assert.equal(answer.value, directValue([[2], [4], [4], [5, "=STDEV.S(A1:A4)"]], 4 - 1, 1));
  });

  it("answers a spilled array as rows, and the engine's message on failure", () => {
    assert.deepEqual(evaluateFormula({ formula: "=SEQUENCE(2,3)" }).value, [
      [1, 2, 3],
      [4, 5, 6],
    ]);
    const failed = evaluateFormula({ formula: "=FOO(1)" });
    assert.deepEqual(failed.value, { error: "#NAME?" });
    assert.equal(failed.message, "Unknown function: FOO");
  });

  it("cuts a spill past MAX_OUTPUT_CELLS by whole rows", () => {
    const answer = evaluateFormula({ formula: `=SEQUENCE(${MAX_OUTPUT_CELLS},2)` });
    assert.equal(answer.truncated, true);
    assert.ok(Array.isArray(answer.value));
    assert.equal(answer.value.length, MAX_OUTPUT_CELLS / 2);
  });

  it("evaluates on a named sheet among several, and at a chosen cell", () => {
    const sheets: SheetInput[] = [
      { name: "Prices", cells: { A1: 3, A2: 4 } },
      { name: "Calc", cells: { A1: 10 } },
    ];
    assert.equal(evaluateFormula({ formula: "=SUM(Prices!A1:A2)*A1", sheets, sheet: "calc" }).value, 70);
    const placed = evaluateFormula({ formula: "=ROW()", sheets, sheet: "Calc", at: "D9" });
    assert.equal(placed.at, "D9");
    assert.equal(placed.value, 9);
  });

  it("takes a context of MAX_INPUT_CELLS cells, the formula's own cell not counted", () => {
    const side = Math.sqrt(MAX_INPUT_CELLS);
    const cells = Object.fromEntries(
      Array.from({ length: MAX_INPUT_CELLS }, (_, index) => [`${indexToColumn(index % side)}${Math.floor(index / side) + 1}`, 1]),
    );
    const answer = evaluateFormula({ formula: `=SUM(A1:${indexToColumn(side - 1)}${side})`, cells });
    assert.equal(answer.value, MAX_INPUT_CELLS);
  });

  it("names the single context sheet after `sheet`", () => {
    assert.equal(evaluateFormula({ formula: "=Data!A1*2", cells: { A1: 21 }, sheet: "Data" }).value, 42);
  });
});

describe("evaluateFormula: refused inputs", () => {
  const refuses = (input: Parameters<typeof evaluateFormula>[0], pattern: RegExp) =>
    assert.throws(
      () => evaluateFormula(input),
      (error) => error instanceof ToolInputError && pattern.test(error.message),
    );

  it("refuses both cells and sheets, an unknown sheet, an occupied or bad `at`, and a long formula", () => {
    refuses({ formula: "=1", cells: {}, sheets: [{ name: "S", cells: {} }] }, /not both/);
    refuses({ formula: "=1", sheets: [{ name: "S", cells: {} }], sheet: "T" }, /No sheet is named "T"/);
    refuses({ formula: "=1", cells: { A1: 1 }, at: "a1" }, /already holds/);
    refuses({ formula: "=1", at: "A1:B2" }, /plain A1/);
    refuses({ formula: `=${"1+".repeat(5000)}1` }, /limit is 8192/);
  });

  it("refuses a context that leaves no room below it", () => {
    refuses({ formula: "=1", cells: { A10000: 1 } }, /outside the grid/);
  });

  it("leaves wrong types to the schema", () => {
    [{}, { formula: "" }, { formula: 1 }, { formula: "=1", cells: [] }, { formula: "=1", sheets: [] }].forEach((input) =>
      assert.equal(evaluateFormulaInput.safeParse(input).success, false, JSON.stringify(input)),
    );
  });
});
