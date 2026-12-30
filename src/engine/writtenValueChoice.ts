// Whether a text answers only values written in it, and can be calculated one time fewer: a literal, or a choice each
// of whose answers is one, deciding by nothing that draws. Stated as what is permitted: a reference, a call, an array,
// an empty answer, a malformed choice, a name handed on (a callback, a bound name) or any other text is turned away.

import { isLogicalName } from "./boundNames";
import { evaluatesAlike } from "./answersAlike";
import { writtenNames, type WrittenName } from "./calledText";
import { loneWrittenError } from "./errorLiterals";
import { stripOuterParens } from "./outerParens";
import { isLoneLiteral } from "./stringLiterals";
import { adjacentCallParts, choiceAnswerTexts } from "./writtenReferenceChoice";

const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE)$/i;
const SHORTEST_STRING = 2;

/** Whether `text` is one number, logical, string or error literal and nothing else; a lone quote is no string. */
const isValueLiteral = (text: string): boolean =>
  NUMBER_OR_LOGICAL.test(text) || (text.length >= SHORTEST_STRING && isLoneLiteral(text)) || loneWrittenError(text) !== undefined;

// The argument counts a choice is called with when it is not refused as malformed.
const WELL_FORMED: Readonly<Record<string, (argCount: number) => boolean>> = {
  IF: (argCount) => argCount === 3,
  CHOOSE: (argCount) => argCount >= 2,
  IFS: (argCount) => argCount >= 2 && argCount % 2 === 0,
  SWITCH: (argCount) => argCount >= 3,
};

/** Whether `text` is an IF, CHOOSE, IFS or SWITCH called with an argument count it accepts. */
function isWellFormedChoice(text: string): boolean {
  const call = adjacentCallParts(text);
  return call !== null && WELL_FORMED[call.name]?.(call.args.length) === true;
}

/** Whether `text` answers only values written in it: a literal, or a well-formed IF, CHOOSE, IFS or SWITCH whose every
 *  answer does. A decider's value is never the answer, and its error is no reference. */
export function answersWrittenValue(text: string): boolean {
  const written = stripOuterParens(text.trim()).trim();
  if (isValueLiteral(written)) return true;
  const answers = isWellFormedChoice(written) ? choiceAnswerTexts(written) : null;
  return answers !== null && answers.length > 0 && answers.every(answersWrittenValue);
}

// A LET or LAMBDA binds names that may stand for a drawing function.
const BINDING_CALL = /^(?:LET|LAMBDA)$/i;

/** Whether a written name can hand on no draw: a reference, a logical word, or a call to a built-in that binds nothing. */
const handsOnNoDraw = (written: WrittenName, isBuiltIn: (name: string) => boolean): boolean =>
  written.isReference || (written.callOpen === -1 ? isLogicalName(written.name) : isBuiltIn(written.name.toUpperCase()) && !BINDING_CALL.test(written.name));

/** Whether `text` answers only values written in it (`answersWrittenValue`) and draws nothing however often it is
 *  calculated: it answers alike (`evaluatesAlike`) and writes no name but references, logical words and calls to
 *  built-ins, so no callback is handed on by name. Only then may a probe for its reference be left out. */
export function answersWrittenValueDrawingNothing(text: string, isBuiltIn: (name: string) => boolean): boolean {
  if (!answersWrittenValue(text) || !evaluatesAlike(text, isBuiltIn)) return false;
  return writtenNames(text).every((written) => handsOnNoDraw(written, isBuiltIn));
}
