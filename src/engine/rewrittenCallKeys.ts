import { parseFunctionArgs } from "./expressionText";
import { FUNCTION_NAME_SOURCE } from "./functionName";
import { readAheadKey } from "./readAheadValues";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { caughtKeyName } from "./caughtArgument";
import { argumentStarts } from "./argumentStarts";
import { choiceKey, choiceKeyParts } from "./choiceKey";
import { placeAfterRewrite, type PlacedArguments } from "./rewrittenChoicePlace";
import { isHandedAcross } from "./operandAlone";
import { cellFormulaTexts } from "./cellFormulaTexts";
import type { FormulaValue } from "./types";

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
export function rekeyedCall(name: string, argsStr: string, rewritten: string): (key: string, values?: readonly FormulaValue[]) => string {
  const built: { rename?: (key: string, values: readonly FormulaValue[]) => string } = {};
  return (key, values = []) => {
    built.rename ??= renaming(name, argsStr, rewritten);
    return built.rename(key, values);
  };
}

function renaming(name: string, argsStr: string, rewritten: string): (key: string, values: readonly FormulaValue[]) => string {
  const args = parseFunctionArgs(argsStr);
  const after = sameCallArguments(name, args.length, rewritten);
  if (after === null) return (key) => key;
  const [ownKey, choiceKeyOf] = [ownKeyRenaming(name, args, after), choiceKeyRenaming(name, args, rewritten.trim(), after)];
  return (key, values) => choiceKeyOf(ownKey(key), values);
}

function ownKeyRenaming(name: string, args: readonly string[], after: readonly string[]): (key: string) => string {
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

/** A key a decision kept for the call as written (choiceKey.ts) renamed for it rewritten as `rewritten`: only where the
 *  key's choice is this call, argument for argument, and its operand stands alone in an argument the rewrite left as written. */
function choiceKeyRenaming(
  name: string,
  args: readonly string[],
  rewritten: string,
  after: readonly string[],
): (key: string, values: readonly FormulaValue[]) => string {
  const placedAfter = placed(rewritten, after);
  const before = new Map<string, PlacedArguments | null>();
  return (key, values) => {
    const parts = placedAfter === null ? null : choiceKeyParts(key);
    if (parts === null || placedAfter === null || !isHandedAcross(parts.choice, parts, values, cellFormulaTexts())) return key;
    if (!before.has(parts.choice)) before.set(parts.choice, writtenAs(name, args, parts.choice));
    const written = before.get(parts.choice) ?? null;
    const moved = written === null ? null : placeAfterRewrite(written, placedAfter, parts.place, parts.text);
    return moved === null ? key : choiceKey(rewritten, moved, parts.text);
  };
}

/** Where the arguments of `choice` stand in it when it is the call `name` over exactly `args`, else null. */
function writtenAs(name: string, args: readonly string[], choice: string): PlacedArguments | null {
  const found = sameCallArguments(name, args.length, choice);
  return found !== null && found.every((arg, at) => arg === args[at]) ? placed(choice, found) : null;
}

const placed = (call: string, args: readonly string[]): PlacedArguments | null => {
  const starts = argumentStarts(call);
  return starts === null ? null : { args, starts };
};
