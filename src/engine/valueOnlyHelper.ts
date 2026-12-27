/**
 * A MAP or BYROW call whose whole answer is a table of values, so LET binding it calculates it once: each input an array
 * constant, and a LAMBDA, taking one parameter per input, whose body draws and reads nothing but its parameters
 * (`drawsOnlyNumbers` with each parameter standing for a number). Every other text is no such call. Pure.
 */

import { parseArrayConstant } from "./arrayExpression";
import { drawsOnlyNumbers } from "./drawnChoiceDecider";
import { wholeCall } from "./heldDecisions";
import { parseLambda } from "./nameBinding";

// A parameter is read as a number standing in its place; any number serves, as only the grammar is checked.
const STAND_IN = "1";

/** How many array inputs each helper takes before its LAMBDA, or undefined for any other count. */
const INPUTS: Readonly<Record<string, (count: number) => boolean>> = {
  MAP: (count) => count >= 1,
  BYROW: (count) => count === 1,
};

const escaped = (name: string): string => name.replace(/[.\\]/g, (char) => `\\${char}`);

/** `name` written whole in a body, in any case; `called` matches it only before a bracket, as a call. */
const nameIn = (name: string, called: boolean): RegExp => new RegExp(`(?<![\\w.])${escaped(name)}(?![\\w.])${called ? "\\s*\\(" : "(?!\\s*\\()"}`, "gi");

/** `body` with each of `names` written as a number; null where a parameter is called, which would invoke it. */
function withParametersAsNumbers(body: string, names: readonly string[]): string | null {
  if (names.some((name) => nameIn(name, true).test(body))) return null;
  return names.reduce((text, name) => text.replace(nameIn(name, false), STAND_IN), body);
}

/** Whether `text` is such a helper call. */
export function isValueOnlyHelper(text: string): boolean {
  const call = wholeCall(text);
  const takes = call === null ? undefined : INPUTS[call.name];
  if (call === null || takes === undefined) return false;
  const inputs = call.args.slice(0, -1);
  const lambda = parseLambda((call.args.at(-1) ?? "").trim());
  if (lambda === null || !takes(inputs.length) || lambda.params.length !== inputs.length) return false;
  if (lambda.params.some((param) => param.optional) || !inputs.every((input) => parseArrayConstant(input.trim()) !== null)) return false;
  const body = withParametersAsNumbers(
    lambda.body,
    lambda.params.map((param) => param.name),
  );
  return body !== null && drawsOnlyNumbers(body);
}
