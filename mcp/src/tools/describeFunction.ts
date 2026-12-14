import { describeFunction as describeAgentcalcFunction, registeredFunctionsByCategory, type FunctionDescription } from "agentcalc";
import { MAX_SUGGESTIONS } from "../limits.ts";
import type { DescribeFunctionInput } from "../schemas.ts";
import { ToolInputError } from "../toolInputError.ts";

export const FUNCTIONS_DOCUMENTATION_URL = "https://github.com/receptron/agentcalc/blob/main/docs/functions.md";
/** Letters of an unknown name a suggestion must start with when no name contains it. */
const SUGGESTION_PREFIX_LENGTH = 3;

/** agentcalc's own description of the function, and a link to its category in the documentation. */
export interface DescribeFunctionAnswer extends FunctionDescription {
  documentation: string;
}

// GitHub's heading anchor: lower case, punctuation dropped, each space a hyphen ("Date & Time" -> "date--time").
const headingAnchor = (heading: string): string =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, "")
    .replace(/ /g, "-");

const suggestionsFor = (wanted: string, names: readonly string[]): string[] => {
  const containing = names.filter((name) => name.includes(wanted) || wanted.includes(name));
  const close = containing.length > 0 ? containing : names.filter((name) => name.startsWith(wanted.slice(0, SUGGESTION_PREFIX_LENGTH)));
  return close.slice(0, MAX_SUGGESTIONS);
};

const unknownFunction = (wanted: string, names: readonly string[]): ToolInputError => {
  const suggestions = suggestionsFor(wanted, names);
  const hint = suggestions.length > 0 ? ` Close names: ${suggestions.join(", ")}.` : " list_functions lists every name.";
  return new ToolInputError(`${wanted} is not one of agentcalc's functions.${hint}`);
};

export const describeFunction = (input: DescribeFunctionInput): DescribeFunctionAnswer => {
  const wanted = input.name.trim().toUpperCase();
  const described = describeAgentcalcFunction(wanted);
  if (described === undefined) throw unknownFunction(wanted, Object.values(registeredFunctionsByCategory()).flat().toSorted());
  return { ...described, documentation: `${FUNCTIONS_DOCUMENTATION_URL}#${headingAnchor(described.category)}` };
};
