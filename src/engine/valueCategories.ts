// The categories of built-ins that calculate from the values they are handed alone. Information (CELL, INFO, ISREF, …),
// Lookup & Reference, Database and uncategorised functions may read a cell they are not handed.

import { categoryOf, functionRegistry } from "./registry";

const VALUE_CATEGORIES: ReadonlySet<string> = new Set(["Mathematical", "Text", "Logical", "Statistical", "Engineering", "Financial", "Date & Time"]);

/** Whether `name` is a built-in in one of `VALUE_CATEGORIES`. */
export function isValueCategoryCall(name: string): boolean {
  const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name.toUpperCase()) : undefined;
  return definition !== undefined && VALUE_CATEGORIES.has(categoryOf(definition));
}
