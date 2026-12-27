/**
 * A held fallback (filterOccurrences.ts) calculated from drawing references rather than being one: an aggregate whose
 * arguments are references `isHeldReference` permits and written numbers or cells, or such a reference computed with
 * a number. Held whole, it is calculated the one time its reader commits to it. Pure.
 */

import { parseFunctionArgs } from "./expressionText";
import { isGridReference, isHeldReference } from "./heldReferenceText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";

const AGGREGATE = /^(?:SUM|AVERAGE|MIN|MAX|COUNT|COUNTA|PRODUCT)\(/i;
const NUMBER = String.raw`\d+(?:\.\d+)?`;
const OPERATOR = String.raw`[-+*/]`;
const NUMBER_AFTER = new RegExp(String.raw`\s*${OPERATOR}\s*${NUMBER}$`);
const NUMBER_BEFORE = new RegExp(String.raw`^${NUMBER}\s*${OPERATOR}\s*`);
const PLAIN_NUMBER = new RegExp(`^${NUMBER}$`);

/** Whether `argument` is a written value an aggregate may read beside a held reference: a number, a cell or a range. */
const isWrittenArgument = (argument: string): boolean => PLAIN_NUMBER.test(argument) || isGridReference(argument, false) || isGridReference(argument, true);

/** Whether `text` is an aggregate call over held references and written values, holding at least one reference. */
function aggregatesReferences(text: string): boolean {
  const open = text.indexOf("(");
  if (!AGGREGATE.test(text) || closingBracket(blankedLiterals(text), open) !== text.length - 1) return false;
  const args = parseFunctionArgs(text.slice(open + 1, -1)).map((arg) => arg.trim());
  return args.some(isHeldReference) && args.every((arg) => isHeldReference(arg) || isWrittenArgument(arg));
}

/** Whether `text` is a held reference computed with a number written after or before it. */
function computesReference(text: string): boolean {
  const after = NUMBER_AFTER.exec(text);
  if (after !== null && isHeldReference(text.slice(0, after.index))) return true;
  const before = NUMBER_BEFORE.exec(text)?.[0];
  return before !== undefined && isHeldReference(text.slice(before.length));
}

/** Whether the fallback `text`, written without surrounding spaces, is a result calculated from held references. */
export const isHeldResult = (text: string): boolean => aggregatesReferences(text) || computesReference(text);
