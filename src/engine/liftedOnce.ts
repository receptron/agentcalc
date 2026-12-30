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

/** Whether `text` answers alike each time it is calculated: no draw, workbook function or draw handed by name. */
export const answersAlikeOnce = (text: string): boolean =>
  evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name)) && handedDrawStarts(text).size === 0;

/** `liftedOperands` of `name`'s `call`, none where they are only one-value folds (`withoutOnlyOneValueFolds`). */
export const liftedOnce = (name: string, call: string): ArrayOperand[] => withoutOnlyOneValueFolds(call, liftedOperands(name, call), answersAlikeOnce);

const CHOICE_END_READING: ChoiceEndReading = {
  takesArguments: (name, count) => {
    const definition = functionRegistry.get(name);
    return definition !== undefined && takesArgumentCount(definition, count) && takesOwnCount(name, count);
  },
  answersAlike: answersAlikeOnce,
};

/** Whether the call `call`, the cell's whole formula `rootFormula` (`standsAsWholeFormula`), reads its arguments itself
 *  in place of a lift over `operands` (`readsDrawnChoiceEnds`); a piece of a larger formula is lifted as before. */
export const readsChoiceEndsItself = (call: string, operands: readonly ArrayOperand[], rootFormula: string | undefined): boolean =>
  standsAsWholeFormula(call, rootFormula) && readsDrawnChoiceEnds(call, operands, CHOICE_END_READING);
