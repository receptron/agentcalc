/** What heldDecisions.ts needs to know of the workbook, from the function registry and the sheets it has. */

import { vetoesDecisions, type DecisionReader } from "./heldDecisions";
import { functionRegistry, isFunctionValueName } from "./registry";
import { excelFormMentionsMissingSheet, mentionsMissingSheet } from "./sheetMentions";
import { takesArgumentCount } from "./functionArity";
import { choosesCallables, isFunctionValueText } from "./functionValues";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { isToolPakFunction } from "./emptyArgumentRefusal";
import { answersAlikeReadAhead } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { withoutUnaryPlus } from "./unaryPlus";

/** How a decision is found among `sheetNames`. */
export const decisionReader = (sheetNames: readonly string[] | undefined): DecisionReader => ({
  isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
  mentionsMissingSheet: (text) => mentionsMissingSheet(text, sheetNames),
  takesArguments: (name, count) => {
    const definition = functionRegistry.get(name);
    return definition !== undefined && takesArgumentCount(definition, count);
  },
  namesFunction: (text) => isFunctionValueText(text, isFunctionValueName),
  readsWhenNeeded: readsArgumentWhenNeeded,
  refusesBeforeReading: isToolPakFunction,
  handsAnew: (text) => !answersAlikeReadAhead(text, blankedLiterals(text)),
  choosesCallables: (text) => choosesCallables(withoutUnaryPlus(text), isFunctionValueName),
});

/** Whether a cell may hold drawn decisions among `sheetNames`: checked on its formula as written, names written in
 *  (`excelForm`, before any reference is rewritten), and again once its literals are in the evaluator's form. */
export const cellMayHoldDecisions = (excelForm: string, written: string, sheetNames: readonly string[]): boolean =>
  !excelFormMentionsMissingSheet(excelForm, sheetNames) && !vetoesDecisions(written, decisionReader(sheetNames));
