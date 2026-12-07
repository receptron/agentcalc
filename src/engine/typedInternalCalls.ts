/**
 * A call a formula writes to one of the engine's own functions (ARRAY.BLANK, LAMBDA.OMITTED, LAMBDA.APPLY, LET.VALUE,
 * LAMBDA.CALLED) is read as Excel reads a call of a name no function has: the whole call is #NAME?, its arguments
 * never evaluated. The engine keeps writing these names in its own rewriting, after this reading. Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";

const UNKNOWN_CALL = "#NAME?";

/** Every engine name has a `.`, so a formula without one writes none. */
const NAME_PART_SEPARATOR = ".";

interface Reading {
  readonly written: string[];
  /** The brackets of a dropped call still open; dropping ends when its own bracket closes, spaces before it kept. */
  open: number;
  dropping: boolean;
}

const isSpace = (token: FormulaToken): boolean => token.text.trim() === "";
const bracketChange = (token: FormulaToken): number => (token.text === "(" ? 1 : token.text === ")" ? -1 : 0);

function droppedStep(reading: Reading, token: FormulaToken): Reading {
  reading.open += bracketChange(token);
  reading.dropping = reading.open > 0 || isSpace(token);
  return reading;
}

/** `body` (a formula without its `=`) with each call of a name `isInternal` accepts written as #NAME?. */
export function withTypedInternalCallsUnknown(body: string, isInternal: (name: string) => boolean): string {
  if (!body.includes(NAME_PART_SEPARATOR)) return body;
  const tokens = formulaTokens(body);
  const isTypedCall = (token: FormulaToken, index: number): boolean =>
    isInternal(token.text) && tokens.slice(index + 1).find((next) => !isSpace(next))?.text === "(";
  const start: Reading = { written: [], open: 0, dropping: false };
  const read = tokens.reduce((reading: Reading, token, index): Reading => {
    if (reading.dropping) return droppedStep(reading, token);
    reading.dropping = isTypedCall(token, index);
    reading.written.push(reading.dropping ? UNKNOWN_CALL : token.text);
    return reading;
  }, start);
  return read.written.join("");
}
