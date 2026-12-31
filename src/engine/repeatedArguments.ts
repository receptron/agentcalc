import { HELD_VALUE } from "./boundNames";
import { splitArguments } from "./nameBinding";
import { blankedLiterals } from "./percentOperator";

// An argument that never lifts a call over a one-cell array: a number, a string, a name (a LET binding or a boolean),
// or a reference written as one.
const NEVER_LIFTS = /^(?:[+-]?[\d.]+(?:E[+-]?\d+)?%?|"_*"|[\p{L}_\\][\p{L}\p{N}_.]*|\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)$/iu;

/** Index of the bracket closing the one opening at `open` in `code`, whose literals are blanked, or -1. */
function closingBracket(code: string, open: number): number {
  const depth = { value: 0 };
  const closing = Array.from(code.slice(open)).findIndex((char) => {
    if (char === "(" || char === "{") depth.value += 1;
    else if (char === ")" || char === "}") depth.value -= 1;
    return depth.value === 0;
  });
  return closing === -1 ? -1 : open + closing;
}

/** Every argument written in `code`, whose literals are blanked: each bracketed group's top-level parts, in capitals. */
function writtenArguments(code: string): string[] {
  return Array.from(code.matchAll(/\(/g)).flatMap(({ index = 0 }) => {
    const close = closingBracket(code, index);
    return close === -1 ? [] : splitArguments(code.slice(index + 1, close)).map((part) => part.toUpperCase());
  });
}

const mayLift = (argument: string): boolean => argument !== "" && !NEVER_LIFTS.test(argument) && !argument.startsWith(`${HELD_VALUE}(`);

/** Whether `formula` writes an argument that may lift a call more than once, outside its string literals: two reads of
 *  one operand may take it in roles that disagree, so a formula writing one reads as it always did. */
export function writesAnArgumentTwice(formula: string): boolean {
  const seen = new Set<string>();
  return writtenArguments(blankedLiterals(formula))
    .filter(mayLift)
    .some((argument) => seen.size === seen.add(argument).size);
}
