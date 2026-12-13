import { registeredFunctionsByCategory } from "agentcalc";
import type { ListFunctionsInput } from "../schemas.ts";
import { ToolInputError } from "../toolInputError.ts";

export interface ListFunctionsAnswer {
  total: number;
  categories: Record<string, string[]>;
}

const pickCategories = (all: Record<string, string[]>, category: string | undefined): [string, string[]][] => {
  const entries = Object.entries(all);
  if (category === undefined) return entries;
  const picked = entries.filter(([name]) => name.toUpperCase() === category.trim().toUpperCase());
  if (picked.length === 0) throw new ToolInputError(`No category "${category}"; the categories are ${Object.keys(all).join(", ")}`);
  return picked;
};

export const listFunctions = (input: ListFunctionsInput): ListFunctionsAnswer => {
  const query = input.query?.trim().toUpperCase() ?? "";
  const matching = pickCategories(registeredFunctionsByCategory(), input.category)
    .map(([category, names]): [string, string[]] => [category, names.filter((name) => name.includes(query))])
    .filter(([, names]) => names.length > 0);
  return { total: matching.reduce((total, [, names]) => total + names.length, 0), categories: Object.fromEntries(matching) };
};
