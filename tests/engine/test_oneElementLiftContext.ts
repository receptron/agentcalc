// A call lifted over one cell reads the evaluator context when and where a lift over a table reads it: the same cell's
// element scope, the evaluation looked up inside it and called bare, the kept shape read once after the element, the
// shape the refusal check is handed honoured.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { evaluateFormula, evaluateKeepingBlanks } from "../../src/engine/evaluator.ts";
import type { EvaluatorContext } from "../../src/engine/evaluatorContext.ts";
import type { TableShape } from "../../src/engine/arrayExpression.ts";
import { insideElements } from "../../src/engine/elementCalls.ts";
import { divZeroError } from "../../src/engine/formulaError.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

const INSIDE = 4;
const OUTSIDE = 5;
const CELL = { row: 0, col: 2 };
const AWAY = { row: 9, col: 9 };

/** A context over a sheet whose every range reads one 1, its nested evaluation answering `element`. */
function sheetContext(element: () => CellValue, extra: Partial<EvaluatorContext> = {}): EvaluatorContext {
  return { getCellValue: () => 1, getRangeValues: () => [1], evaluateFormula: element, currentCell: CELL, ...extra };
}

const scoped = (): CellValue => (insideElements(CELL) ? INSIDE : OUTSIDE);

describe("a lift over one cell reads its context as a lift over a table does", () => {
  it("evaluates its element inside the scope of the cell the lift was met in, though the refusal check moves the cell", () => {
    const context = sheetContext(scoped);
    context.refusesTable = (): boolean => {
      context.currentCell = AWAY;
      return false;
    };
    assert.deepEqual(evaluateFormula("ABS(A1:A1)", context), INSIDE);
  });

  it("looks its evaluation up inside the element scope", () => {
    const context = sheetContext(() => OUTSIDE);
    Object.defineProperty(context, "evaluateValue", { get: () => (insideElements(CELL) ? scoped : () => OUTSIDE) });
    assert.deepEqual(evaluateFormula("ABS(A1:A1)", context), INSIDE);
  });

  it("calls its evaluation with no receiver", () => {
    const context = sheetContext(() => OUTSIDE);
    context.evaluateValue = function (this: unknown): FormulaValue {
      return this === undefined ? INSIDE : OUTSIDE;
    };
    assert.deepEqual(evaluateFormula("ABS(A1:A1)", context), INSIDE);
  });
});

describe("a lift over one cell reads the shapes as a lift over a table does", () => {
  it("reads the kept shape once, after the element", () => {
    const order: string[] = [];
    const context = sheetContext(() => {
      order.push("element");
      return INSIDE;
    });
    Object.defineProperty(context, "keepsOneCellTable", {
      get: () => {
        order.push("keepsOneCellTable");
        return false;
      },
    });
    assert.deepEqual(evaluateFormula("ABS(A1:A1)", context), INSIDE);
    assert.deepEqual(order, ["element", "keepsOneCellTable"]);
  });

  it("lets an error the kept shape's read throws through, outside the element's error catch", () => {
    const context = sheetContext(() => INSIDE);
    Object.defineProperty(context, "keepsOneCellTable", {
      get: () => {
        throw divZeroError();
      },
    });
    assert.throws(
      () => evaluateFormula("ABS(A1:A1)", context),
      (failure: unknown) => failure instanceof Error && failure.message === divZeroError().message,
    );
  });
});

describe("a lift over one cell or more reads the shape as a lift over a table does", () => {
  it("does not read the kept shape for a wider array", () => {
    const context = sheetContext(() => INSIDE);
    Object.defineProperty(context, "keepsOneCellTable", {
      get: () => {
        if (!insideElements(CELL)) throw divZeroError();
        return false;
      },
    });
    assert.deepEqual(evaluateFormula("ABS({1,2})", context), [[INSIDE, INSIDE]]);
  });

  it("answers the table the refusal check reshapes the one cell to", () => {
    const evaluated = { count: 0 };
    const context = sheetContext(() => {
      evaluated.count += 1;
      return INSIDE;
    });
    context.refusesTable = (shape: TableShape): boolean => {
      shape.rows = 2;
      return false;
    };
    assert.deepEqual(evaluateFormula("ABS(A1:A1)", context), [[INSIDE], [INSIDE]]);
    assert.equal(evaluated.count, 2);
  });

  it("reads a reshaped side the refusal check made a getter only as the table lift reads it", () => {
    (["rows", "columns"] as const).forEach((side) => {
      const counts = { evaluations: 0, reads: 0 };
      const context = sheetContext(() => {
        counts.evaluations += 1;
        return counts.evaluations;
      });
      context.refusesTable = (shape: TableShape): boolean => {
        Object.defineProperty(shape, side, { get: () => ((counts.reads += 1) === 2 ? 2 : 1) });
        return false;
      };
      assert.deepEqual(evaluateFormula("ABS(A1:A1)", context), side === "rows" ? [[1], [2]] : [[1, 2]], side);
    });
  });

  it("hands back a host's answer without reading its prototype once the element is left", () => {
    ["ABS(A1:A1)", "ABS(A1:A2)"].forEach((formula) => {
      const answer = new Proxy(DIV_ZERO_ERROR, {
        getPrototypeOf: () => {
          throw new Error("prototype read");
        },
      });
      const context = sheetContext(() => answer);
      context.refusesTable = (shape: TableShape): boolean => {
        Object.defineProperty(shape, "rows", { get: () => 1 });
        return false;
      };
      assert.equal(evaluateKeepingBlanks(formula, context), answer, formula);
    });
  });
});
