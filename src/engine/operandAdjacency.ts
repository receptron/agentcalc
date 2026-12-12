/**
 * Whether two operands of a formula stand side by side with no operator between them. Excel reads a
 * space between two references as their intersection (`A1:B2 B1:C3`) and nothing else: text, a number
 * or an error literal beside another operand is a formula it cannot read (`"a" "b"`, `"a"B1`). Pure.
 */

import { isWhitespace, otherText, type FormulaToken } from "./formulaTokens";

/** Two tokens that follow each other once whitespace is set aside, whether whitespace stood between, and
 *  whether each is a row number in a range (`6` in `6:3`, `3` in `$E1 6:3`): a reference, not a number. */
export interface SolidPair {
  previous: FormulaToken;
  token: FormulaToken;
  spaced: boolean;
  previousInRange: boolean;
  tokenInRange: boolean;
}

interface SolidToken {
  token: FormulaToken;
  spaced: boolean;
}

const OPERAND_KINDS = new Set(["text", "number", "error", "word", "sheet"]);
// `#` ends a spilled range (`A1#`), `%` a percentage; `[`…`]` holds a table's columns (`T[Col]`, `[@Col]`) or a workbook (`[Book]S!A1`).
const ENDS_AN_OPERAND = new Set(")}%#]");
const STARTS_AN_OPERAND = new Set("({[");
// What may stand on either side of the intersection space: a name or reference, or a bracket around one.
// An error literal stands for a reference too: a deleted range is written `#REF!` and the formula still reads.
const REFERENCE_KINDS = new Set(["word", "sheet", "error"]);
const OPENS_A_CALL = "(";
const RANGE_OPERATOR = ":";

const endsOperand = (token: FormulaToken): boolean => OPERAND_KINDS.has(token.kind) || ENDS_AN_OPERAND.has(otherText(token) ?? "");
const startsOperand = (token: FormulaToken): boolean => OPERAND_KINDS.has(token.kind) || STARTS_AN_OPERAND.has(otherText(token) ?? "");

/** The tokens outside whitespace, each noting whether whitespace came before it. */
function solidTokens(tokens: readonly FormulaToken[]): SolidToken[] {
  const state = { spaced: false };
  return tokens.flatMap((token) => {
    if (isWhitespace(token)) {
      state.spaced = true;
      return [];
    }
    const solid = { token, spaced: state.spaced };
    state.spaced = false;
    return [solid];
  });
}

/** Whether the solid token at `at` touches a range operator on either side. */
const touchesRange = (solid: readonly SolidToken[], at: number): boolean =>
  otherText(solid[at - 1]?.token) === RANGE_OPERATOR || otherText(solid[at + 1]?.token) === RANGE_OPERATOR;

/** Each solid token after the first, with the one before it. */
export function solidPairs(tokens: readonly FormulaToken[]): SolidPair[] {
  const solid = solidTokens(tokens);
  return solid.slice(1).map(({ token, spaced }, index) => ({
    previous: solid[index]?.token ?? token,
    token,
    spaced,
    previousInRange: touchesRange(solid, index),
    tokenInRange: touchesRange(solid, index + 1),
  }));
}

/** A call written right after its name or a bracket (`SUM(`, `LAMBDA(x,x)(3)`), or after a name across spaces. */
const isCall = ({ previous, token }: SolidPair): boolean => otherText(token) === OPENS_A_CALL && (previous.kind === "word" || otherText(previous) === ")");

/** One reference written in pieces: a table's name before its `[`, a workbook's `]` before the sheet it names. */
const isOneReference = ({ previous, token, spaced }: SolidPair): boolean =>
  !spaced && ((previous.kind === "word" && otherText(token) === "[") || (otherText(previous) === "]" && REFERENCE_KINDS.has(token.kind)));

/** Two references around the intersection space, either perhaps in brackets. */
const isIntersection = ({ previous, token, previousInRange, tokenInRange }: SolidPair): boolean =>
  (previousInRange || REFERENCE_KINDS.has(previous.kind) || ")#]".includes(otherText(previous) ?? "-")) &&
  (tokenInRange || REFERENCE_KINDS.has(token.kind) || "([".includes(otherText(token) ?? "-"));

/** A name written right after a number (`1FOO`), which the engine reads as an unknown name (#NAME?). */
const isNameAfterNumber = ({ previous, token, spaced }: SolidPair): boolean => !spaced && previous.kind === "number" && token.kind === "word";

/** Whether the pair is two operands Excel cannot read side by side. */
function standTogether(pair: SolidPair): boolean {
  if (!endsOperand(pair.previous) || !startsOperand(pair.token)) return false;
  if (isCall(pair) || isNameAfterNumber(pair) || isOneReference(pair)) return false;
  return !(pair.spaced && isIntersection(pair));
}

/** Whether every two operands in `tokens` have an operator between them, or are references meeting at a space. */
export const operandsApart = (tokens: readonly FormulaToken[]): boolean => !solidPairs(tokens).some(standTogether);
