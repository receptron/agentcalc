// Whether a text answers only values written in it, and can be calculated one time fewer: a literal, or a choice by
// one decider each of whose answers is one, deciding by nothing that draws. Stated as what is permitted: a reference,
// a call, an array, an empty answer, a malformed or nested choice, a name handed on (a callback, a bound name) or any
// other text is turned away.

import { isLogicalName } from "./boundNames";
import { evaluatesAlike } from "./answersAlike";
import { writtenNames, type WrittenName } from "./calledText";
import { loneWrittenError } from "./errorLiterals";
import { stripOuterParens } from "./outerParens";
import { blankedWords, isWrittenPlainly } from "./drawnChoiceText";
import { endOfStringLiteral } from "./expressionText";
import { adjacentCallParts, choiceAnswerTexts } from "./writtenReferenceChoice";

const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE)$/i;
const QUOTE = '"';
// Written after a text, so a literal left open runs past it rather than ending where the text does.
const PAST_END = " ";

/** Whether `text` is one string literal in double quotes, closed by a quote no backslash escapes. */
const isClosedString = (text: string): boolean => text.startsWith(QUOTE) && endOfStringLiteral(`${text}${PAST_END}`, 0) === text.length;

/** Whether `text` is one number, logical, string or error literal and nothing else. */
const isValueLiteral = (text: string): boolean => NUMBER_OR_LOGICAL.test(text) || isClosedString(text) || loneWrittenError(text) !== undefined;

// The choices decided by one decider, with the argument counts they are called with when not refused as malformed. An
// IFS, a SWITCH or a nested choice decides by several, and reading it again after one fails repeats those before it.
const ONE_DECIDER: Readonly<Record<string, (argCount: number) => boolean>> = {
  IF: (argCount) => argCount === 3,
  CHOOSE: (argCount) => argCount >= 2,
};

/** Whether the function `name` is registered to take `argCount` arguments. */
type AcceptsArgCount = (name: string, argCount: number) => boolean;

/** Whether `text` answers only values written in it: a literal, or a well-formed IF or CHOOSE (one `accepts` too)
 *  every answer of which is a literal. A decider's value is never the answer, and its error is no reference. */
export function answersWrittenValue(text: string, accepts: AcceptsArgCount = () => true): boolean {
  const written = stripOuterParens(text.trim()).trim();
  if (isValueLiteral(written)) return true;
  const call = adjacentCallParts(written);
  if (call === null || ONE_DECIDER[call.name]?.(call.args.length) !== true || !accepts(call.name, call.args.length)) return false;
  const answers = choiceAnswerTexts(written);
  return answers !== null && answers.every((answer) => isValueLiteral(stripOuterParens(answer.trim()).trim()));
}

// A LET or LAMBDA binds names that may stand for a drawing function.
const BINDING_CALL = /^(?:LET|LAMBDA)$/i;

/** The built-ins a text may call, as the registry tells them. */
export interface BuiltIns {
  readonly isBuiltIn: (name: string) => boolean;
  readonly acceptsArgCount: AcceptsArgCount;
  /** Whether the built-in reads an argument as a range, a reading repeated with each read of the choice around it. */
  readonly readsRanges: (name: string) => boolean;
}

/** Whether a written name can hand on no draw and reads no range: a reference, a logical word, or a call to a built-in
 *  that binds nothing and reads no argument as a range. */
const isPermittedName = (written: WrittenName, builtIns: BuiltIns): boolean => {
  if (written.isReference) return true;
  if (written.callOpen === -1) return isLogicalName(written.name);
  const name = written.name.toUpperCase();
  return builtIns.isBuiltIn(name) && !BINDING_CALL.test(name) && !builtIns.readsRanges(name);
};

/** Whether `text` answers only values written in it (`answersWrittenValue`, each choice called with an argument count
 *  its built-in takes) and draws nothing however often it is calculated: it answers alike (`evaluatesAlike`), is
 *  written plainly (`isWrittenPlainly`: no sheet, range or mark beyond names, numbers, operators and brackets), and
 *  writes no name but references, logical words and calls to built-ins reading no range, so no callback is handed on
 *  by name and no range reading is repeated. */
export function answersWrittenValueDrawingNothing(text: string, builtIns: BuiltIns): boolean {
  const words = blankedWords(text);
  if (!answersWrittenValue(text, builtIns.acceptsArgCount) || !isWrittenPlainly(words)) return false;
  return evaluatesAlike(text, builtIns.isBuiltIn) && writtenNames(words).every((written) => isPermittedName(written, builtIns));
}
