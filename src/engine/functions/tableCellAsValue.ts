/**
 * When an argument's one-cell table reading already says what its reading as one value would: the second reading,
 * which decides a choosing call again, can then be skipped.
 */

import { isCellFreeChoice } from "../aggregateCalculated";
import { blankedLiterals } from "../percentOperator";
import { isBareName, writtenNames } from "../calledText";

// A binding's empty value is 0 in the table but #VALUE! as one value, so a call that binds names reads by its own rules.
const BINDING_CALL = /^(?:LET|LAMBDA)(?:\.|$)/i;
// An array constant reads as a table, whose text or logical cell is no number; one written value reads by scalar rules.
const ARRAY_CONSTANT = "{";

/** Whether `arg` names only references and calls of built-ins that bind no name, so a number its table holds is its value. */
export const namesNoBinding = (arg: string, isBuiltIn: (name: string) => boolean): boolean =>
  writtenNames(arg).every((written) => !isBareName(written) && (written.callOpen === -1 || (isBuiltIn(written.name) && !BINDING_CALL.test(written.name))));

/** Whether `arg` is written with literals and the allowlisted choosing calls alone, and no array constant, so text or
 *  a logical its table holds reads as one value by the scalar rules. */
export const writesOneValue = (arg: string): boolean => !blankedLiterals(arg).includes(ARRAY_CONSTANT) && isCellFreeChoice(arg);
