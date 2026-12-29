// The categories of built-ins that read no cell they are not handed. Information (CELL, INFO, ISREF, …), Lookup &
// Reference, Database and uncategorised functions may, so they are turned away, some of them safe, by choice.

import { categoryOf, functionRegistry } from "./registry";

const VALUE_CATEGORIES: ReadonlySet<string> = new Set(["Mathematical", "Text", "Logical", "Statistical", "Engineering", "Financial", "Date & Time"]);

/** Whether `name` is a built-in in one of `VALUE_CATEGORIES`. */
export function isValueCategoryCall(name: string): boolean {
  const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name.toUpperCase()) : undefined;
  return definition !== undefined && VALUE_CATEGORIES.has(categoryOf(definition));
}
