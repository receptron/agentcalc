/** gridArg answers a calculation that fails as its error value without calculating it again, so a volatile one is
 *  drawn once; a missing sheet still fails through the handler's own read, and an unknown failure escapes. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import { gridArg } from "../../src/engine/functions/linest.ts";
import { divZeroError, FormulaError, invalidRefError, unknownError } from "../../src/engine/formulaError.ts";
import { failureAsValue } from "../../src/engine/argumentFailure.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const COLUMN: CellValue[][] = [[1], [2], [3], [4]];

/** A context whose table read of `F()` fails with `failure` on the first draw and answers COLUMN after it, as a
 *  volatile calculation may; every other text reads as COLUMN. Each draw of `F()` is counted. */
function drawingContext(failure: FormulaError | Error): { context: FunctionContext; draws: string[] } {
  const draws: string[] = [];
  const read = (text: string): CellValue[][] => {
    if (text !== "F()") return COLUMN;
    draws.push(text);
    if (draws.length === 1) throw failure;
    return COLUMN;
  };
  const context: FunctionContext = {
    functionName: "LINEST",
    getCellValue: () => 0,
    getRangeValues: (range) => read(range).flat(),
    getRangeGrid: read,
    evaluateFormula: failureAsValue((text: string): CellValue => read(text)[0]?.[0] ?? 0),
    sheetNames: ["S"],
  };
  return { context, draws };
}

describe("gridArg on a calculation that fails", () => {
  it("answers the failure's error value from the one draw", () => {
    const { context, draws } = drawingContext(divZeroError());
    assert.deepEqual(gridArg("F()", context), [[spreadsheetError("#DIV/0!")]]);
    assert.deepEqual(draws, ["F()"]);
  });

  it("lets an unknown failure, or one that is no formula error, escape", () => {
    const unknown = unknownError("unreadable");
    assert.throws(
      () => gridArg("F()", drawingContext(unknown).context),
      (thrown) => thrown === unknown,
    );
    const plain = new Error("not a formula error");
    assert.throws(
      () => gridArg("F()", drawingContext(plain).context),
      (thrown) => thrown === plain,
    );
  });

  it("reads a missing sheet through the handler's own read, which decides whether it escapes", () => {
    const reads: string[] = [];
    const context: FunctionContext = {
      functionName: "LINEST",
      getCellValue: () => 0,
      getRangeValues: () => [],
      getRangeGrid: (range) => {
        throw invalidRefError(range);
      },
      evaluateFormula: (formula) => {
        reads.push(formula);
        return spreadsheetError("#REF!");
      },
      sheetNames: ["S"],
    };
    assert.deepEqual(gridArg("Missing!A1:A3", context), [[spreadsheetError("#REF!")]]);
    assert.deepEqual(gridArg("(Missing!A1:A3)", context), [[spreadsheetError("#REF!")]]);
    assert.deepEqual(reads, ["Missing!A1:A3", "(Missing!A1:A3)"]);
  });

  it("gives LINEST the error a plain failing argument gives it, from one draw", () => {
    const { context, draws } = drawingContext(divZeroError());
    const answer = functionRegistry.get("LINEST")?.handler(["F()"], context);
    const plain = functionRegistry.get("LINEST")?.handler(["F()"], { ...context, getRangeGrid: () => [[spreadsheetError("#DIV/0!")]] });
    assert.deepEqual(answer, plain);
    assert.deepEqual(draws, ["F()"]);
  });
});
