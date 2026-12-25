// The parts of a text written as one LET call, each name it binds written as a number where it stands for a value.

import { isValidName } from "./boundNames";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { calledNamesAt } from "./answersAlike";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";
import { functionRegistry } from "./registry";

const LET_NAME = "LET";
// A number standing where a bound name is written: a value, never a reference, a call or a name.
const VALUE_DIGIT = "0";
const LOGICALS: ReadonlySet<string> = new Set(["TRUE", "FALSE"]);
// The characters a split LET may write outside its literals: ASCII names, numbers, arrays and operators, no sign that
// makes a reference (`:`, `#`, `!`, `$`) and nothing a name scan could read otherwise than the evaluator.
const PERMITTED_SIGNS = /^[A-Za-z0-9_.\s+\-*/^&=<>,;(){}"]*$/;

/** The arguments of `text` when it is one LET call and nothing else (`LET(x,RAND(),x)`), else null. */
function letArguments(text: string): string[] | null {
  const trimmed = text.trim();
  const [first] = writtenNames(trimmed);
  if (first?.start !== 0 || first.name.toUpperCase() !== LET_NAME || first.callOpen !== first.end) return null;
  const close = closingBrackets(blankedLiterals(trimmed))[first.callOpen] ?? -1;
  if (close !== trimmed.length - 1) return null;
  const args = parseFunctionArgs(trimmed.slice(first.callOpen + 1, close));
  // Past the count LET takes the evaluator refuses the call, so its parts are never split.
  const takes = functionRegistry.get(LET_NAME)?.maxArgs ?? 0;
  return args.length >= 3 && args.length <= takes && args.length % 2 === 1 ? args : null;
}

/** Whether `written` is a built-in function called, or a logical: the only names a part may write but its own. */
const isPermittedName = (written: WrittenName): boolean =>
  !written.isReference && (written.callOpen === -1 ? LOGICALS.has(written.name.toUpperCase()) : functionRegistry.isBuiltIn(written.name.toUpperCase()));

/** `part` with each name of `bound` written as a number of its width, or null unless every name in it is a value bound
 *  before it, written bare, or a name `isPermittedName` permits other than LET, which could bind these names again. */
function boundAsValues(part: string, bound: readonly string[], binding: readonly string[]): string | null {
  const chars = part.split("");
  const names = writtenNames(part);
  const isLocal = (written: WrittenName): boolean => !written.isReference && binding.includes(written.name.toUpperCase());
  const locals = names.filter(isLocal);
  const valueOnly = locals.every((written) => isBareName(written) && bound.includes(written.name.toUpperCase()));
  const othersPermitted = names.every((written) => isLocal(written) || (isPermittedName(written) && written.name.toUpperCase() !== LET_NAME));
  if (!valueOnly || !othersPermitted) return null;
  locals.forEach((written) => chars.fill(VALUE_DIGIT, written.start, written.end));
  const substituted = chars.join("");
  return binding.some((name) => writesName(substituted, name)) ? null : substituted;
}

/** Whether `name` is still written in `text` outside its literals, after any character but a name character: a bound
 *  name the name scan passed over (`1x`). A run of digits before it counts, so some safe texts are refused. */
function writesName(text: string, name: string): boolean {
  const escaped = name.replace(/[.\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z_.\\\\])${escaped}(?![A-Za-z0-9_.])`, "i").test(blankedLiterals(text));
}

/** Whether the name scan reads as a call every call the draw scan finds in `text`. Only such a text is split: a call
 *  the name scan passes over (after a digit) could bind or call anything. */
function readsEveryCall(text: string): boolean {
  const calls = new Set(writtenNames(text).flatMap((written) => (written.callOpen === -1 ? [] : [written.start])));
  return calledNamesAt(blankedLiterals(text)).every(({ start }) => calls.has(start));
}

/** When `text` is one LET call whose names are distinct valid names, its value parts and its calculation, in written
 *  order, each with the names bound before it written as numbers; else null. A part written empty is turned away. */
export function letBoundParts(text: string): string[] | null {
  const args = letArguments(text);
  if (args === null || !PERMITTED_SIGNS.test(blankedLiterals(text)) || !readsEveryCall(text)) return null;
  const names = args.filter((_, index) => index % 2 === 0 && index < args.length - 1).map((name) => name.trim().toUpperCase());
  if (!names.every(isValidName) || new Set(names).size !== names.length) return null;
  const parts = args.filter((_, index) => index % 2 === 1 || index === args.length - 1);
  if (parts.some((part) => part.trim() === "")) return null;
  const written = parts.map((part, index) => boundAsValues(part, names.slice(0, index), names));
  return written.every((part): part is string => part !== null) ? written : null;
}
