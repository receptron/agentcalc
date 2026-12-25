// The parts of a text written as one LET call, each name it binds written as a number where it stands for a value.

import { isValidName } from "./boundNames";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { errorLiteralsBlanked } from "./errorLiteralsBlanked";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";
import { functionRegistry } from "./registry";

const LET_NAME = "LET";
// A number standing where a bound name is written: a value, never a reference, a call or a name.
const VALUE_DIGIT = "0";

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

/** `part` with each name of `bound` written as a number of its width, or null when a name LET binds is written there
 *  other than as a value bound before it (called, as a sheet or range start, or before its binding), or when it writes
 *  a LET of its own, which could bind one of these names again. Names are read past error literals (`#N/A/LET(`). */
function boundAsValues(part: string, bound: readonly string[], binding: readonly string[]): string | null {
  const chars = part.split("");
  const names = writtenNames(errorLiteralsBlanked(part));
  if (names.some((written) => written.callOpen !== -1 && written.name.toUpperCase() === LET_NAME)) return null;
  const isLocal = (written: WrittenName): boolean => !written.isReference && binding.includes(written.name.toUpperCase());
  const locals = names.filter(isLocal);
  const valueOnly = locals.every((written) => isBareName(written) && bound.includes(written.name.toUpperCase()));
  if (!valueOnly) return null;
  locals.forEach((written) => chars.fill(VALUE_DIGIT, written.start, written.end));
  return chars.join("");
}

/** When `text` is one LET call whose names are distinct valid names, its value parts and its calculation, in written
 *  order, each with the names bound before it written as numbers; else null. A part written empty is turned away. */
export function letBoundParts(text: string): string[] | null {
  const args = letArguments(text);
  if (args === null) return null;
  const names = args.filter((_, index) => index % 2 === 0 && index < args.length - 1).map((name) => name.trim().toUpperCase());
  if (!names.every(isValidName) || new Set(names).size !== names.length) return null;
  const parts = args.filter((_, index) => index % 2 === 1 || index === args.length - 1);
  if (parts.some((part) => part.trim() === "")) return null;
  const written = parts.map((part, index) => boundAsValues(part, names.slice(0, index), names));
  return written.every((part): part is string => part !== null) ? written : null;
}
