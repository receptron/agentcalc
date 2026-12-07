/**
 * Whether a LET call answers one value of its own, or a reference or a table. The answer's shape
 * cannot tell: a table of one cell reads as its one value. AND / OR / XOR skip the text of a
 * reference or a table but take a value written directly, so they must know. Pure: text in, the
 * test for a table injected.
 */

import { closesBeforeEnd } from "./callExtent";
import { parseFunctionArgs } from "./expressionText";
import { substituteNames, type Binding } from "./nameBinding";
import { isSoleReference } from "./spillCandidate";
import { stripOuterParens } from "./outerParens";
import { NAME_SOURCE } from "./nameCharacters";

const LET_CALL = /^\s*LET\s*\(([\s\S]*)\)\s*$/i;
const CALL = new RegExp(String.raw`^\s*${NAME_SOURCE}\s*\(([\s\S]*)\)\s*$`, "u");

/** Whether `text` is one call and nothing more (`CHOOSE(1,x)`, not `LEN(x)+1`). */
const isSingleCall = (text: string): boolean => {
  const inner = CALL.exec(text)?.[1];
  return inner !== undefined && !closesBeforeEnd(inner);
};

/** The names of a LET's pairs bound to what they are written as, each through the names before it. */
function writtenBindings(pairs: string[]): Binding[] {
  const bound: Binding[] = [];
  Array.from({ length: pairs.length / 2 }, (_, index) => index * 2).forEach((at) => {
    const name = pairs[at]?.trim() ?? "";
    bound.push({ name, text: `(${substituteNames(pairs[at + 1] ?? "", bound)})` });
  });
  return bound;
}

/** Whether `text` is a LET call whose calculation, its names written out, is neither a reference nor
 *  a table (`answersTable`): `LET(x,"a",x)` is the text "a"; `LET(x,A1,x)` and `LET(x,{"a"},x)` are not. */
export function letAnswersOneValue(text: string, answersTable: (written: string) => boolean): boolean {
  const inner = LET_CALL.exec(stripOuterParens(text))?.[1];
  if (inner === undefined || closesBeforeEnd(inner)) return false;
  const args = parseFunctionArgs(inner);
  if (args.length < 3 || args.length % 2 === 0) return false;
  const calculation = substituteNames(args.at(-1) ?? "", writtenBindings(args.slice(0, -1))).trim();
  const bare = stripOuterParens(calculation);
  // A calculation that is itself a LET answers what that LET answers. Any other single call may
  // answer a reference (`CHOOSE(1,x)`, `IF(c,x)`, `INDEX(…)`), so it keeps the table reading.
  if (LET_CALL.test(bare)) return letAnswersOneValue(bare, answersTable);
  if (isSingleCall(bare)) return false;
  return !isSoleReference(bare) && !answersTable(bare) && !answersTable(calculation);
}
