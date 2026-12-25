import { parseFunctionArgs } from "./expressionText";
import { FUNCTION_NAME_SOURCE } from "./functionName";
import { readAheadKey } from "./readAheadValues";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { caughtKeyName } from "./caughtArgument";

const WHOLE_CALL = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\((.*)\\)$`, "is");

/** The arguments of `rewritten` when it is one whole call named `name` with `count` arguments, else null. */
function sameCallArguments(name: string, count: number, rewritten: string): string[] | null {
  const text = rewritten.trim();
  const [, rewrittenName = "", rewrittenArgs = ""] = text.match(WHOLE_CALL) ?? [];
  if (rewrittenName.toUpperCase() !== name.toUpperCase()) return null;
  if (closingBracket(blankedLiterals(text), rewrittenName.length) !== text.length - 1) return null;
  const after = parseFunctionArgs(rewrittenArgs);
  return after.length === count ? after : null;
}

/** A key kept for the call `name(argsStr)` renamed for the same call rewritten as `rewritten`, argument by argument;
 *  any other key, or a rewrite that changed the name or the count of arguments, as it is. Built on first use, and
 *  linear in the call's length: a key differs from its renamed one only in the arguments that follow its place. */
export function rekeyedCall(name: string, argsStr: string, rewritten: string): (key: string) => string {
  const built: { rename?: (key: string) => string } = {};
  return (key) => {
    built.rename ??= renaming(name, argsStr, rewritten);
    return built.rename(key);
  };
}

function renaming(name: string, argsStr: string, rewritten: string): (key: string) => string {
  const args = parseFunctionArgs(argsStr);
  const after = sameCallArguments(name, args.length, rewritten);
  if (after === null) return (key) => key;
  // Permitted: exactly the places the call's own keys are made with, spelled as `readAheadKey` spells them.
  const places = new Set(args.map((_, at) => String(at)));
  // A catcher's kept first argument is keyed at its first place only (caughtArgument.ts).
  const placesOf = new Map([
    [headOf(name), places],
    [headOf(caughtKeyName(name)), new Set(["0"])],
  ]);
  const [tail, renamedTail] = [tailOf(args), tailOf(after)];
  return (key) => {
    const [keyName = "", at = "", ...rest] = key.split("\u0000");
    const permitted = placesOf.get(keyName)?.has(at) === true;
    return permitted && rest.join("\u0000") === tail ? [keyName, at, renamedTail].join("\u0000") : key;
  };
}

const headOf = (name: string): string => readAheadKey(name, [], 0).split("\u0000")[0] ?? "";

const tailOf = (args: readonly string[]): string => readAheadKey("", args, 0).split("\u0000").slice(2).join("\u0000");
