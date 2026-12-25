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
import { characterBefore, followsNameCharacter } from "./nameCharacters";

/** Whether a call `name` written with `writtenArgs` reads them: false for a name no function has or a count it refuses. */
export type ReadsArguments = (name: string, writtenArgs: readonly string[]) => boolean;

// Only these forms skip the read-ahead; any other keeps it, drawing as before rather than answering differently.
const CALL_NAME_BEFORE = /[A-Za-z_][\w.]*$/;
const REFERENCE_CALLS: ReadonlySet<string> = new Set(["OFFSET", "INDIRECT", "TRIMRANGE", "ANCHORARRAY"]);
const QUALIFIERS = new Set(["!", "$", "'"]);
const DECIDING_KINDS: ReadonlySet<string> = new Set(["literal", "error"]);

/** Whether the range end starting at `at` in `text` is never read (see the file's note). */
export const rangeEndUnread = (text: string, at: number, readsArguments: ReadsArguments): boolean =>
  insideRefusedCall(blankedLiterals(text), at, readsArguments) || decidedBefore(text, at);

/** Whether a call whose brackets hold `at` of literal-blanked `blanked` is refused before it reads its arguments. */
function insideRefusedCall(blanked: string, at: number, readsArguments: ReadsArguments): boolean {
  return openingsAround(blanked, at).some((open) => {
    const name = refusableCallName(blanked, open);
    const close = closingBracket(blanked, open);
    return name !== undefined && close !== -1 && !readsArguments(name, parseFunctionArgs(blanked.slice(open + 1, close)));
  });
}

/** The upper-cased name of the call whose bracket opens at `open`, where it has a permitted form (see above). */
function refusableCallName(blanked: string, open: number): string | undefined {
  const name = CALL_NAME_BEFORE.exec(blanked.slice(0, open))?.[0];
  if (name === undefined) return undefined;
  const start = open - name.length;
  const standsAlone = !followsNameCharacter(blanked, start) && !QUALIFIERS.has(characterBefore(blanked, start));
  return standsAlone && !REFERENCE_CALLS.has(name.toUpperCase()) ? name.toUpperCase() : undefined;
}

/** The offsets, in UTF-16 code units as `at` is, of the `(` brackets still open at `at`, outermost first. */
function openingsAround(blanked: string, at: number): number[] {
  return blanked
    .slice(0, at)
    .split("")
    .reduce<number[]>((open, char, index) => {
      if (char === "(") open.push(index);
      else if (char === ")") open.pop();
      return open;
    }, []);
}

/** Whether `at` starts an operand of a range chain whose deciding operand, a value or an error, ends before it. */
function decidedBefore(text: string, at: number): boolean {
  const tokens = formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS);
  const tokenAt = tokenStarts(tokens).indexOf(at);
  const chain = rangeChains(tokens).find(({ operands }) => operands.some(({ first }) => first === tokenAt));
  const deciding = chain === undefined ? undefined : decidingOperand(chain);
  return deciding !== undefined && DECIDING_KINDS.has(deciding.kind) && deciding.last < tokenAt;
}

/** The offset of each token's start, in UTF-16 code units. */
function tokenStarts(tokens: readonly { text: string }[]): number[] {
  const starts: number[] = [];
  tokens.reduce((offset, token) => {
    starts.push(offset);
    return offset + token.text.length;
  }, 0);
  return starts;
}
