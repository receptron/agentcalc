/**
 * Whether an aggregate's argument is one range chain whose ends are written cells or IFERROR / IFNA calls of two
 * arguments whose first answers alike however often it is calculated (`A1:IFERROR(1/0,A3)`). Only such an argument is
 * read with its catchers written as the cells they pass, in the argument's turn: calculating such a first draws
 * nothing, so no draw moves out of its turn. A drawing first, a LET end or anything else is read as before.
 */

import { referenceEnds } from "./heldReferenceText";
import { isCellReferenceArgument } from "./cellReferenceArgument";
import { callParts } from "./unionCalls";
import { answersAlikeAhead } from "./referenceCalls";
import { isRangeWithNonReferenceText } from "./registry";

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);
const CATCHER_ARGUMENTS = 2;

/** Whether `end` is an IFERROR or IFNA of two arguments whose first answers alike however often it is calculated. */
function isAlikeCatcher(end: string): boolean {
  const call = callParts(end);
  return call !== null && CATCHERS.has(call.name) && call.args.length === CATCHER_ARGUMENTS && answersAlikeAhead(call.args[0] ?? "");
}

/** Whether `arg` is one range chain with an end that is no reference, each end a written cell or an alike catcher. */
export function endsAtAlikeCatcher(arg: string): boolean {
  if (!isRangeWithNonReferenceText(arg)) return false;
  return referenceEnds(arg).every((end) => isAlikeCatcher(end) || isCellReferenceArgument(end));
}
