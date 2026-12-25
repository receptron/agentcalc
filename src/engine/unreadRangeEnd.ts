/**
 * Whether a range end at a place in a formula is never read when the formula is evaluated: the call holding it is
 * refused before it reads its arguments (a name no function has, or an argument count it does not take), or an
 * operand before it in its range chain is a value or an error that decides the range. Pure: reads formula text.
 */

import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { formulaTokens } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import { decidingOperand, rangeChains } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

/** Whether a call `name` taking `count` arguments reads them: false for a name no function has or a count it refuses. */
export type ReadsArguments = (name: string, count: number) => boolean;

const CALL_NAME_BEFORE = /([A-Za-z_][\w.]*)\s*$/;
const DECIDING_KINDS: ReadonlySet<string> = new Set(["literal", "error", "calculation"]);

/** Whether the range end starting at `at` in `text` is never read (see the file's note). */
export const rangeEndUnread = (text: string, at: number, readsArguments: ReadsArguments): boolean =>
  insideRefusedCall(blankedLiterals(text), at, readsArguments) || decidedBefore(text, at);

/** Whether a call whose brackets hold `at` of literal-blanked `blanked` is refused before it reads its arguments. */
function insideRefusedCall(blanked: string, at: number, readsArguments: ReadsArguments): boolean {
  return openingsAround(blanked, at).some((open) => {
    const name = CALL_NAME_BEFORE.exec(blanked.slice(0, open))?.[1];
    const close = closingBracket(blanked, open);
    return name !== undefined && close !== -1 && !readsArguments(name.toUpperCase(), parseFunctionArgs(blanked.slice(open + 1, close)).length);
  });
}

/** The offsets of the `(` brackets still open at `at`, outermost first. */
function openingsAround(blanked: string, at: number): number[] {
  return [...blanked.slice(0, at)].reduce<number[]>((open, char, index) => {
    if (char === "(") open.push(index);
    else if (char === ")") open.pop();
    return open;
  }, []);
}

/** Whether an operand before `at` in the range chain holding `at` is a value or an error deciding that range. */
function decidedBefore(text: string, at: number): boolean {
  const tokens = formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS);
  const starts = tokens.reduce<number[]>((offsets, token) => [...offsets, (offsets.at(-1) ?? 0) + token.text.length], [0]);
  const tokenAt = starts.indexOf(at);
  const chain = rangeChains(tokens).find(({ operands }) => operands.some(({ first, last }) => first <= tokenAt && tokenAt <= last));
  const deciding = chain === undefined ? undefined : decidingOperand(chain);
  return deciding !== undefined && DECIDING_KINDS.has(deciding.kind) && (starts[deciding.first] ?? 0) < at;
}
