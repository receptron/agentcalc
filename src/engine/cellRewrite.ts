/**
 * The formula as the evaluator holds it on the way to its reading, and a text rewritten whole from it read as standing
 * for it. Pure: the evaluator supplies the evaluation.
 */
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

/** The formula as `evaluateNamed` reads it on the way to `referenced`, for the readings that look back at it. */
export interface WrittenForms {
  inlined: string;
  resolved: string;
  ranges: Map<string, FormulaValue>;
  /** Whether the formula is the cell's own (`isCellPart`). */
  isCellPart: () => boolean;
}

/** Evaluates (by `evaluate`) a text rewritten whole from a formula, standing for it: for the cell's formula (or a part
 *  `isCellPart` accepts) as `cellRewrite`. */
export const cellStanding =
  (evaluate: (text: string, context: EvaluatorContext) => FormulaValue) =>
  (isPart: boolean, context: EvaluatorContext) =>
  (rewritten: string): FormulaValue =>
    evaluate(rewritten, isPart ? { ...context, cellRewrite: rewritten } : context);
