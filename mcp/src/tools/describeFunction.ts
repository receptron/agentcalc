import { isRegisteredFunction, registeredFunctionsByCategory } from "agentcalc";
import { MAX_SUGGESTIONS } from "../limits.ts";
import type { DescribeFunctionInput } from "../schemas.ts";
import { ToolInputError } from "../toolInputError.ts";

export const FUNCTIONS_DOCUMENTATION_URL = "https://github.com/receptron/agentcalc/blob/main/docs/functions.md";
/** Letters of an unknown name a suggestion must start with when no name contains it. */
const SUGGESTION_PREFIX_LENGTH = 3;

export interface DescribeFunctionAnswer {
  name: string;
  /** null for a built-in name the published list leaves out. */
  category: string | null;
  documentation: string;
  note: string;
}

const NOTE = "agentcalc's public API publishes each function's name and category but not its arguments or a description; the documentation link describes it.";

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
  const categories = Object.entries(registeredFunctionsByCategory());
  const category = categories.find(([, names]) => names.includes(wanted))?.[0] ?? null;
  if (category === null && !isRegisteredFunction(wanted)) throw unknownFunction(wanted, categories.flatMap(([, names]) => names).toSorted());
  const documentation = category === null ? FUNCTIONS_DOCUMENTATION_URL : `${FUNCTIONS_DOCUMENTATION_URL}#${headingAnchor(category)}`;
  return { name: wanted, category, documentation, note: NOTE };
};
