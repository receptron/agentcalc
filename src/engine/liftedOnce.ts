/**
 * The operands a call is lifted over, with the lift dropped where its only operands are one-value folds
 * (oneValueFolds.ts): the call then reads each fold once, as `LET` binding it does.
 */
import { evaluatesAlike } from "./answersAlike";
import { handedDrawStarts } from "./drawnOperands";
import { withoutOnlyOneValueFolds } from "./oneValueFolds";
import type { ArrayOperand } from "./arrayExpression";
import { functionRegistry, liftedOperands } from "./registry";
import { takesArgumentCount } from "./functionArity";
import { takesOwnCount } from "./heldDecisions";
import { readsDrawnChoiceEnds, standsAsWholeFormula, type ChoiceEndReading } from "./drawnChoiceEnds";
import { boxReference } from "./catcherRangePartner";
import type { CellCoordinates } from "./cellCoordinates";
import type { EvaluatorContext } from "./evaluatorContext";

/** Whether `text` answers alike each time it is calculated: no draw, workbook function or draw handed by name. */
export const answersAlikeOnce = (text: string): boolean =>
  evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name)) && handedDrawStarts(text).size === 0;

/** `liftedOperands` of `name`'s `call`, none where they are only one-value folds (`withoutOnlyOneValueFolds`). */
export const liftedOnce = (name: string, call: string): ArrayOperand[] => withoutOnlyOneValueFolds(call, liftedOperands(name, call), answersAlikeOnce);

/** What a call over choice ends asks of its formula and sheet. */
type ChoiceEndContext = Pick<EvaluatorContext, "rootFormula" | "currentCell" | "writtenValuesOnly">;

const takesArguments = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesArgumentCount(definition, count) && takesOwnCount(name, count);
};

/** The registry's counts, and cells read as the formula's own or as written values on its sheet. */
const choiceEndReading = ({ currentCell, writtenValuesOnly }: ChoiceEndContext): ChoiceEndReading => ({
  takesArguments,
  holdsWrittenValue: (cell: CellCoordinates) => {
    const own = currentCell !== undefined && currentCell.row === cell.row && currentCell.col === cell.col;
    return own || (writtenValuesOnly?.(boxReference({ firstRow: cell.row, lastRow: cell.row, firstCol: cell.col, lastCol: cell.col })) ?? false);
  },
});

/** Whether the call `call`, the cell's whole formula (`standsAsWholeFormula`), reads its arguments itself
 *  in place of a lift over `operands` (`readsDrawnChoiceEnds`); a piece of a larger formula is lifted as before. */
export const readsChoiceEndsItself = (call: string, operands: readonly ArrayOperand[], context: ChoiceEndContext): boolean =>
  standsAsWholeFormula(call, context.rootFormula) && readsDrawnChoiceEnds(call, operands, choiceEndReading(context));
