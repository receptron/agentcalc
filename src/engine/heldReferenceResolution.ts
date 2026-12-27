/**
 * The reference a held fallback (heldReferenceText.ts) names, resolved the one time its reader commits to it: a whole
 * call as the call's reference, a range as its ends resolved in written order and joined, the first end's error the
 * whole's, so a later end is not drawn after it.
 */

import { calledReferenceOf } from "./answeredReferences";
import type { EvaluatorContext } from "./evaluatorContext";
import { withRangeChainsBoundedInEvaluatorForm } from "./evaluatorFormReading";
import { isGridReference, referenceEnds } from "./heldReferenceText";
import { indexCallReference, resolvedCall } from "./referenceCalls";
import { VALUE_ERROR, isSpreadsheetError } from "./spreadsheet-errors";

const INDEX_NAME = "INDEX";
const RANGE_OPERATOR = ":";

/** The reference `end` names: a written cell as written, else its call's reference or error code. */
function endReference(end: string, context: EvaluatorContext): string {
  if (isGridReference(end, false)) return end;
  const open = end.indexOf("(");
  const name = end.slice(0, open).trim();
  // resolvedCall reads a name it does not know as INDIRECT; INDEX's reference comes from its own reading.
  if (name.toUpperCase() === INDEX_NAME) return indexCallReference(end, context, "area") ?? VALUE_ERROR.code;
  return resolvedCall(name, end.slice(open + 1, -1), context, calledReferenceOf(context));
}

/** The reference the held fallback `text` names, or the error code its first failing end answers. */
export function resolvedHeldReference(text: string, context: EvaluatorContext): string {
  const resolved = referenceEnds(text).reduce<string[]>((done, end) => (done.some(isSpreadsheetError) ? done : [...done, endReference(end, context)]), []);
  return resolved.find(isSpreadsheetError) ?? withRangeChainsBoundedInEvaluatorForm(resolved.join(RANGE_OPERATOR));
}
