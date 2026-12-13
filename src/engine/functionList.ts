// The functions a formula may call, for a host that names them in its own guidance and
// has to keep that list in step with the engine.

import { functionRegistry } from "./functions/index";
import { categoryOf } from "./registry";

/** Each category's function names, sorted; the engine's internal functions are left out. */
export const registeredFunctionsByCategory = (): Record<string, string[]> =>
  Object.fromEntries(
    [...functionRegistry.getFunctionsByCategory()].map(([category, definitions]) => [category, definitions.map((definition) => definition.name).toSorted()]),
  );

/** Whether `name` is one of the engine's own functions, in any case. A workbook's own functions are not. */
export const isRegisteredFunction = (name: string): boolean => functionRegistry.isBuiltIn(name);

/** How a function a formula may call is called: what {@link describeFunction} answers. */
export interface FunctionDescription {
  /** The canonical name, in upper case, as formulas and {@link registeredFunctionsByCategory} write it. */
  name: string;
  /** The category {@link registeredFunctionsByCategory} files it under. */
  category: string;
  /** The fewest arguments the engine accepts; a call with fewer answers an error. */
  minArgs: number;
  /** The most arguments the engine accepts (a call with more answers an error), or `null` when it takes any number. */
  maxArgs: number | null;
  /** One line on what it answers. */
  description: string;
}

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
    maxArgs: definition.maxArgs ?? null,
    description: definition.description ?? "",
  };
};
