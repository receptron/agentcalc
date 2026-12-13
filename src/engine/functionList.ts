// The functions a formula may call, for a host that names them in its own guidance and
// has to keep that list in step with the engine.

import { functionRegistry } from "./functions/index";
import { categoryOf, type FunctionDefinition } from "./registry";

/**
 * Each category's function names, sorted; the engine's internal functions are left out.
 *
 * @returns The names by category, such as `"Statistical"` or `"Text"`.
 */
export const registeredFunctionsByCategory = (): Record<string, string[]> =>
  Object.fromEntries(
    [...functionRegistry.getFunctionsByCategory()].map(([category, definitions]) => [category, definitions.map((definition) => definition.name).toSorted()]),
  );

/**
 * Whether `name` is one of the engine's own functions, in any case. A workbook's own functions are not.
 *
 * @param name - A function name, such as `"xlookup"`.
 * @returns True for a built-in function.
 */
export const isRegisteredFunction = (name: string): boolean => functionRegistry.isBuiltIn(name);

/** How a function a formula may call is called: what {@link describeFunction} answers. */
export interface FunctionDescription {
  /** The canonical name, in upper case, as formulas and {@link registeredFunctionsByCategory} write it. */
  name: string;
  /** The category {@link registeredFunctionsByCategory} files it under. */
  category: string;
  /** The lower bound on the argument count: a call with fewer answers an error. */
  minArgs: number;
  /**
   * The upper bound on the argument count (a call with more answers an error), or `null` when there is none.
   * Between the bounds a function may take its arguments in groups: COUNTIFS and IFS take theirs in pairs.
   */
  maxArgs: number | null;
  /** One line on what it answers. */
  description: string;
}

// The registered maximum of a function taking groups of arguments may end mid-group (COUNTIFS: 255, in pairs), so answer the last whole group.
const mostArguments = ({ minArgs = 0, maxArgs, groupSize = 1 }: FunctionDefinition): number | null =>
  maxArgs === undefined ? null : maxArgs - ((maxArgs - minArgs) % groupSize);

/**
 * The function `name` names, in any case: its category, argument counts and description.
 * `undefined` for a name {@link registeredFunctionsByCategory} does not list: an unknown name, one of the engine's
 * internal helpers, or a workbook's own JavaScript function.
 * @example
 * describeFunction("vlookup"); // { name: "VLOOKUP", category: "Lookup & Reference", minArgs: 3, maxArgs: 4, description: "Looks for …" }
 */
export const describeFunction = (name: string): FunctionDescription | undefined => {
  const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name) : undefined;
  if (definition === undefined || definition.internal === true) return undefined;
  return {
    name: definition.name,
    category: categoryOf(definition),
    minArgs: definition.minArgs ?? 0,
    maxArgs: mostArguments(definition),
    description: definition.description ?? "",
  };
};
