/** A decision written plainly enough that its chosen argument may stand in for it: IF, IFS, CHOOSE or SWITCH (IFS given
 *  pairs), with no array constant or range anywhere in it, so no part of it is lifted over a table. */

import { takesOwnCount } from "./heldDecisions";
import { writtenNames } from "./calledText";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { parseFunctionArgs } from "./expressionText";

const DECIDING_CALLS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);
const TABLE_MARKS = /[{:]/;

/** Whether the call `parts` (its text `blankedCall`, string literals blanked) is a plain decision. */
export const isPlainDecision = (parts: { name: string; args: readonly string[] }, blankedCall: string): boolean =>
  DECIDING_CALLS.has(parts.name) && takesOwnCount(parts.name, parts.args.length) && !TABLE_MARKS.test(blankedCall);

/** Whether every call written in `text` is given an argument count it takes (`takesArguments`): a miscounted one fails
 *  the whole formula, which a decision taken out of it must not turn into a later error. */
export function callsTakeTheirCounts(text: string, takesArguments: (name: string, count: number) => boolean): boolean {
  const blanked = blankedLiterals(text);
  return writtenNames(text).every((written) => {
    if (written.callOpen === -1) return true;
    const close = closingBracket(blanked, written.callOpen);
    const args = close === -1 ? [] : parseFunctionArgs(text.slice(written.callOpen + 1, close));
    return close !== -1 && takesArguments(written.name.toUpperCase(), args.length);
  });
}
