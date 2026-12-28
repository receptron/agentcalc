/**
 * A MAP or BYROW call whose whole answer is a table of values, so LET binding it calculates it once: each input an array
 * constant as written, and a LAMBDA, taking one parameter per input, whose body draws and reads nothing but its parameters
 * (`drawsOnlyNumbers` with each parameter standing for a number). Every other text is no such call. Pure.
 */

import { isWrittenArrayConstant } from "./arrayExpression";
import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { exceedsLambdaParameters } from "./lambdaParameters";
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

/** Whether the token at `at` touches a number or name with no operator between (`2v`, `2.v`), which a number in its
 *  place would merge into one. */
const joinsNeighbour = (tokens: readonly FormulaToken[], at: number): boolean =>
  [tokens[at - 1], tokens[at + 1]].some((token) => token?.kind === "number" || token?.kind === "word");

/** The index of the first token after `at` that is not whitespace, past the end when there is none. */
function solidAfter(tokens: readonly FormulaToken[], at: number): number {
  let index = at + 1;
  while (index < tokens.length && isWhitespace(tokens[index] ?? { text: "" })) index += 1;
  return index;
}

/** `body` with each of `names` written as a number, matched as LAMBDA binds them (whole names, in Excel's case
 *  folding); null where a parameter is called, which would invoke it. */
function withParametersAsNumbers(body: string, names: readonly string[]): string | null {
  const named = new Set(names.map((name) => name.toUpperCase()));
  const tokens = formulaTokens(body);
  const isParameter = (at: number): boolean => tokens[at]?.kind === "word" && named.has(tokens[at]?.text.toUpperCase() ?? "");
  if (tokens.some((_, at) => isParameter(at) && (isOther(tokens[solidAfter(tokens, at)], "(") || joinsNeighbour(tokens, at)))) return null;
  return tokens.map((token, at) => (isParameter(at) ? STAND_IN : token.text)).join("");
}

/** Whether `text` is such a helper call. */
export function isValueOnlyHelper(text: string): boolean {
  const call = wholeCall(text);
  const takes = call === null ? undefined : INPUTS[call.name];
  if (call === null || takes === undefined) return false;
  const inputs = call.args.slice(0, -1);
  const lambda = parseLambda((call.args.at(-1) ?? "").trim());
  if (lambda === null || !takes(inputs.length) || lambda.params.length !== inputs.length || exceedsLambdaParameters(lambda.params.length)) return false;
  if (lambda.params.some((param) => param.optional) || !inputs.every((input) => isWrittenArrayConstant(input.trim()))) return false;
  const body = withParametersAsNumbers(
    lambda.body,
    lambda.params.map((param) => param.name),
  );
  return body !== null && drawsOnlyNumbers(body);
}
