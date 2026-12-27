/**
 * A held fallback (filterOccurrences.ts) calculated from drawing references rather than being one: an aggregate whose
 * arguments are references `isHeldReference` permits and written numbers, cells or ranges, or such a reference computed
 * with a number. Held whole, its references are resolved in the order written, and it is calculated, the one time its
 * reader commits to it. Pure.
 */

import { argumentStarts } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import type { Span } from "./heldDecisions";
import { isGridReference, isHeldReference } from "./heldReferenceText";

const AGGREGATE = /^(?:SUM|AVERAGE|MIN|MAX|COUNT|COUNTA|PRODUCT)\(/i;
const NUMBER = String.raw`\d+(?:\.\d+)?`;
const OPERATOR = String.raw`[-+*/]`;
const NUMBER_AFTER = new RegExp(String.raw`\s*${OPERATOR}\s*${NUMBER}$`);
const NUMBER_BEFORE = new RegExp(String.raw`^${NUMBER}\s*${OPERATOR}\s*`);
const PLAIN_NUMBER = new RegExp(`^${NUMBER}$`);

/** Whether `argument` is a written value an aggregate may read beside a held reference: a number, a cell or a range. */
const isWrittenArgument = (argument: string): boolean => PLAIN_NUMBER.test(argument) || isGridReference(argument, false) || isGridReference(argument, true);

/** The held references among the arguments of `text`, an aggregate call over them and written values; or null. */
function aggregatedReferences(text: string): Span[] | null {
  const starts = AGGREGATE.test(text) ? argumentStarts(text) : null;
  const args = parseFunctionArgs(text.slice(text.indexOf("(") + 1, -1));
  if (starts === null || starts.length !== args.length) return null;
  const spans = args.map((arg, at): Span | null | undefined => {
    const written = arg.trim();
    const from = (starts[at] ?? 0) + arg.indexOf(written);
    if (isHeldReference(written)) return { start: from, end: from + written.length };
    return isWrittenArgument(written) ? undefined : null;
  });
  const references = spans.filter((span): span is Span => span !== null && span !== undefined);
  return spans.includes(null) || references.length === 0 ? null : references;
}

/** The held reference `text` computes with a number written after or before it, as its one span; or null. */
function computedReference(text: string): Span[] | null {
  const after = NUMBER_AFTER.exec(text);
  if (after !== null && isHeldReference(text.slice(0, after.index))) return [{ start: 0, end: after.index }];
  const before = NUMBER_BEFORE.exec(text)?.[0];
  return before !== undefined && isHeldReference(text.slice(before.length)) ? [{ start: before.length, end: text.length }] : null;
}

/** The spans, in the order written, of the held references the fallback `text` (written without surrounding spaces) is
 *  calculated from; null where it is no such result. */
export const heldResultReferences = (text: string): Span[] | null => aggregatedReferences(text) ?? computedReference(text);

/** Whether the fallback `text`, written without surrounding spaces, is a result calculated from held references. */
export const isHeldResult = (text: string): boolean => heldResultReferences(text) !== null;
