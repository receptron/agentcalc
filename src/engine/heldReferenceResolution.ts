/**
 * The reference a held fallback (heldReferenceText.ts) names, resolved the one time its reader commits to it: a whole
 * call as the call's reference, a range as its ends resolved in written order and joined on their sheets, the first end's error the
 * whole's, so a later end is not drawn after it.
 */

import { calledReferenceOf } from "./answeredReferences";
import type { EvaluatorContext } from "./evaluatorContext";
import { withRangeChainsBoundedInEvaluatorForm } from "./evaluatorFormReading";
import { isGridReference, referenceEnds } from "./heldReferenceText";
import { joinedOnSheets } from "./rangeOperandBrackets";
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

/** `ends` joined, each call end replaced right to left by its reference as the range operator joins a call's answer: in
 *  a chain naming a sheet every end keeps its own (rangeOperandBrackets.ts). */
export function joinedEnds(ends: readonly string[], references: readonly string[], own: string | null): string {
  const starts = ends.map((_, at) => ends.slice(0, at).reduce((length, end) => length + end.length + RANGE_OPERATOR.length, 0));
  return ends.reduceRight((text, end, at) => {
    const [reference = end, start = 0] = [references[at], starts[at]];
    if (reference === end) return text;
    const [before, after] = [text.slice(0, start), text.slice(start + end.length)];
    return joinedOnSheets(before, reference, after, own) ?? before + reference + after;
  }, ends.join(RANGE_OPERATOR));
}

/** The reference the held fallback `text` names, or the error code its first failing end answers. */
export function resolvedHeldReference(text: string, context: EvaluatorContext): string {
  const ends = referenceEnds(text);
  const resolved = ends.reduce<string[]>((done, end) => (done.some(isSpreadsheetError) ? done : [...done, endReference(end, context)]), []);
  const failed = resolved.find(isSpreadsheetError);
  return failed ?? withRangeChainsBoundedInEvaluatorForm(joinedEnds(ends, resolved, context.currentSheet ?? null));
}
