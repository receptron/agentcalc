/**
 * A formula that types one of the engine's own function names (ARRAY.BLANK, LAMBDA.OMITTED, LAMBDA.APPLY, LET.VALUE,
 * LAMBDA.CALLED) is read as Excel reads a name no function has: a call is #NAME? whole, its arguments never evaluated,
 * and the name written alone (`MAP({1,2},LET.VALUE)`) is the unknown name's #NAME? too, never the engine's function.
 * The engine keeps writing these names in its own rewriting, after this reading. Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";

const UNKNOWN_NAME = "#NAME?";

/** Every engine name has a `.`, so a formula without one writes none. */
const NAME_PART_SEPARATOR = ".";

// A name beside these is a sheet name (`LET.VALUE!A1`), a name scoped to a sheet, a table or its column: not a function.
const QUALIFIERS_BEFORE = new Set(["!", "["]);
const QUALIFIERS_AFTER = new Set(["!", "[", "]"]);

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

/** The text of the first token past spaces from `index` on, stepping by `step`, or "" at an end. */
function neighbourText(tokens: FormulaToken[], index: number, step: 1 | -1): string {
  const found = step === 1 ? tokens.slice(index + 1).find((token) => !isSpace(token)) : tokens.slice(0, index).findLast((token) => !isSpace(token));
  return found?.text ?? "";
}

/** `body` (a formula without its `=`) with each engine name `isInternal` accepts written as #NAME?: a call of
 *  one with its arguments, and one written alone. */
export function withTypedInternalNamesUnknown(body: string, isInternal: (name: string) => boolean): string {
  if (!body.includes(NAME_PART_SEPARATOR)) return body;
  const tokens = formulaTokens(body);
  const isTypedCall = (token: FormulaToken, index: number): boolean => isInternal(token.text) && neighbourText(tokens, index, 1) === "(";
  const isTypedAlone = (token: FormulaToken, index: number): boolean =>
    isInternal(token.text) && !QUALIFIERS_BEFORE.has(neighbourText(tokens, index, -1)) && !QUALIFIERS_AFTER.has(neighbourText(tokens, index, 1));
  const start: Reading = { written: [], open: 0, dropping: false };
  const read = tokens.reduce((reading: Reading, token, index): Reading => {
    if (reading.dropping) return droppedStep(reading, token);
    reading.dropping = isTypedCall(token, index);
    reading.written.push(reading.dropping || isTypedAlone(token, index) ? UNKNOWN_NAME : token.text);
    return reading;
  }, start);
  return read.written.join("");
}
