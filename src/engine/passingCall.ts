// A call that passes a reference by its text alone beside `:` in a chosen answer (passingRangeChain.ts).

import { isPlainCatcher } from "./passingRangeChain";
import { isPlainCell, isPlainReference, plainLetReference } from "./plainLetReference";
import { isPermittedPick, writtenCall } from "./errorPassingPermit";

const LET_CALL = /^LET\(/i;
const WHOLE_NUMBER = /^\d+$/;
const QUOTED_CELL = /^"\$?[A-Z]{1,3}\$?\d+"$/i;

/** Whether a function takes a call to it of `count` arguments, IFS in pairs. */
export type TakesArguments = (name: string, count: number) => boolean;

/** Whether `call` is INDEX of a plain reference at written whole numbers, OFFSET of a plain cell by written whole numbers,
 *  or INDIRECT of a quoted A1-style cell, given a count it takes: it names one reference by its written text alone. */
function isPlainReferenceCall(call: string, takes: TakesArguments): boolean {
  const parts = writtenCall(call.trim());
  if (parts === null || !takes(parts.name, parts.args.length)) return false;
  const [first = "", ...rest] = parts.args.map((arg) => arg.trim());
  const numbers = rest.every((arg) => WHOLE_NUMBER.test(arg));
  if (parts.name === "INDEX") return isPlainReference(first) && numbers;
  if (parts.name === "OFFSET") return isPlainCell(first) && numbers;
  return parts.name === "INDIRECT" && rest.length === 0 && QUOTED_CELL.test(first);
}

/** Whether `call` is IFERROR or IFNA of a plain cell and a plain reference or a LET passing a plain reference by its
 *  text (plainLetReference.ts), and where `admitsWrittenCalls` (the chain is written so in the cell's own formula) a
 *  pick deciding by written cells alone (errorPassingPermit.ts) or a plain INDEX, OFFSET or INDIRECT, each given a
 *  count it takes (`takes`). */
export const passesByText =
  (takes: TakesArguments, admitsWrittenCalls: boolean) =>
  (call: string): boolean =>
    isPlainCatcher(call) ||
    (LET_CALL.test(call) && plainLetReference(call, (count) => takes("LET", count)) !== null) ||
    (admitsWrittenCalls && (isPermittedPick(call, takes) || isPlainReferenceCall(call, takes)));
