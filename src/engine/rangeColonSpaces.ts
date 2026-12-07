/**
 * Spaces beside the range operator. A run of spaces directly before or after a `:` whose nearest tokens on
 * both sides can be reference operands (`A1 : B2`, `1 : 3`, `A :C`, `Sheet1!A1 : B2`, `INDEX(…) : B2`) is
 * layout, as Excel reads and stores it (`A1:B2`): a space there cannot be the intersection operator, since
 * `:` neither ends nor starts an operand. Any other space, text literals, tabs and line breaks are kept. Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const SPACE = " ";
const RANGE_OPERATOR = ":";
const ROW_NUMBER = /^\d+$/;
const SPACE_BESIDE_COLON = / :|: /;
const BACKWARD = -1;
const FORWARD = 1;

const isSpace = (token: FormulaToken | undefined): boolean => isOther(token, SPACE);

/** A cell, column, row, name or sheet name: what one end of a range can be written as. */
const isReferenceEnd = (token: FormulaToken): boolean =>
  token.kind === "word" || token.kind === "sheet" || (token.kind === "number" && ROW_NUMBER.test(token.text));

const endsLeftOperand = (token: FormulaToken | undefined): boolean => token !== undefined && (isReferenceEnd(token) || isOther(token, ")"));

const startsRightOperand = (token: FormulaToken | undefined): boolean => token !== undefined && (isReferenceEnd(token) || isOther(token, "("));

/** The index of the first token from `from`, stepping by `step`, that is not a space (out of range when none is). */
function nearestNonSpace(tokens: readonly FormulaToken[], from: number, step: number): number {
  let at = from;
  while (isSpace(tokens[at])) at += step;
  return at;
}

/** For each token, whether it is a space beside a `:` between two reference operands. */
export function rangeColonSpaces(tokens: readonly FormulaToken[]): boolean[] {
  const beside = tokens.map(() => false);
  tokens.forEach((token, at) => {
    if (!isOther(token, RANGE_OPERATOR)) return;
    const left = nearestNonSpace(tokens, at + BACKWARD, BACKWARD);
    const right = nearestNonSpace(tokens, at + FORWARD, FORWARD);
    if (!endsLeftOperand(tokens[left]) || !startsRightOperand(tokens[right])) return;
    beside.fill(true, left + 1, at);
    beside.fill(true, at + 1, right);
  });
  return beside;
}

/** The tokens without the spaces `rangeColonSpaces` marks; the same array when there are none. */
export function withoutRangeColonSpaces(tokens: readonly FormulaToken[]): readonly FormulaToken[] {
  const beside = rangeColonSpaces(tokens);
  return beside.includes(true) ? tokens.filter((_, at) => !beside[at]) : tokens;
}

/** A formula body (no leading `=`) without the spaces `rangeColonSpaces` marks; the same string when it has none. */
export function withRangeColonSpacesClosed(body: string, tokens?: readonly FormulaToken[]): string {
  if (!SPACE_BESIDE_COLON.test(body)) return body;
  const read = tokens ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const closed = withoutRangeColonSpaces(read);
  return closed === read ? body : closed.map((token) => token.text).join("");
}
