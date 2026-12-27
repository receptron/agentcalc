/**
 * The cell's own formula as the evaluator reads it, rather than the text the cell holds: normalised by the calculator,
 * its literal unions written as their members' references (unionMemberReading.ts), kept while the cell is calculated
 * so a reading nested in it looks back at the formula it is part of.
 */
import type { EvaluatorContext } from "./evaluatorContext";

interface OwnFormulaRead {
  row: number;
  col: number;
  sheet: string | undefined;
  text: string;
}

const readings: OwnFormulaRead[] = [];

const isOwn = (reading: OwnFormulaRead, context: EvaluatorContext): boolean =>
  reading.row === context.currentCell?.row && reading.col === context.currentCell.col && reading.sheet === context.currentSheet;

/** The formula `context`'s cell is read as, when its root was read as written text other than its own; null otherwise. */
export const ownFormulaRead = (context: EvaluatorContext): string | null => readings.filter((reading) => isOwn(reading, context)).at(-1)?.text ?? null;

/** Whether `read` is the cell's root and not yet the formula it is read as. */
export const readsRootAnew = (read: string, context: EvaluatorContext): boolean =>
  context.rootFormula?.trim() === read.trim() && ownFormulaRead(context)?.trim() !== read.trim();

/** `evaluate` on `written`, the formula `read` with its unions written: as the cell's root, and the formula it is read
 *  as, where `read` was the root. */
export function evaluatedAsWritten<Answer>(written: string, read: string, context: EvaluatorContext, evaluate: (context: EvaluatorContext) => Answer): Answer {
  const cell = context.currentCell;
  if (context.rootFormula?.trim() !== read.trim() || cell === undefined) return evaluate(context);
  readings.push({ row: cell.row, col: cell.col, sheet: context.currentSheet, text: written });
  try {
    return evaluate({ ...context, rootFormula: written });
  } finally {
    readings.pop();
  }
}
