/** What heldDecisions.ts needs to know of the workbook, from the function registry and the sheets it has. */

import { vetoesDecisions, type DecisionReader } from "./heldDecisions";
import { functionRegistry, isFunctionValueName } from "./registry";
import { mentionsMissingSheet } from "./sheetMentions";
import { takesArgumentCount } from "./functionArity";
import { isFunctionValueText } from "./functionValues";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { isToolPakFunction } from "./emptyArgumentRefusal";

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
});

/** Whether a cell whose formula is `written` (names written in, literals in the evaluator's form, sheet spans not yet
 *  expanded) may hold drawn decisions among `sheetNames`. */
export const cellMayHoldDecisions = (written: string, sheetNames: readonly string[]): boolean => !vetoesDecisions(written, decisionReader(sheetNames));
