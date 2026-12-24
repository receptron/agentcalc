import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { codeUnits } from "./codeUnits";

const OPENING = new Set(["(", "{", "["]);
const CLOSING = new Set([")", "}", "]"]);
const LEADING_SPACE = /^\s*/;

/** Where each argument of the one call `call` (`NAME(a, b)`) starts in its text, past the spaces before it; null when
 *  `call` is not one call and nothing after it. A comma inside brackets, braces or a string literal parts no arguments. */
export function argumentStarts(call: string): number[] | null {
  const blanked = blankedLiterals(call);
  const open = blanked.indexOf("(");
  if (open < 1 || closingBracket(blanked, open) !== call.length - 1) return null;
  const depth = { value: 0 };
  const starts = [open + 1];
  codeUnits(blanked.slice(open + 1, call.length - 1)).forEach((char, index) => {
    if (OPENING.has(char)) depth.value += 1;
    if (CLOSING.has(char)) depth.value -= 1;
    if (char === "," && depth.value === 0) starts.push(open + 2 + index);
  });
  return starts.map((start) => start + (LEADING_SPACE.exec(call.slice(start))?.[0].length ?? 0));
}
