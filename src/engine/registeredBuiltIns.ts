// The built-ins as the registry tells them, for a pure rule that takes them injected.

import { categoryOf, functionRegistry } from "./registry";
import type { BuiltIns } from "./writtenValueChoice";

/** Whether `name` is a built-in other than a database function, and whether it is registered to take `argCount` arguments. */
export const REGISTERED_BUILT_INS: Omit<BuiltIns, "readsRanges"> = {
  // A database function evaluates its criteria cells' formulas, which may draw, so it counts as no built-in here.
  isBuiltIn: (name) => functionRegistry.isBuiltIn(name) && categoryOf(functionRegistry.get(name.toUpperCase()) ?? {}) !== "Database",
  acceptsArgCount: (name, argCount) => {
    const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name.toUpperCase()) : undefined;
    return definition !== undefined && argCount >= (definition.minArgs ?? 0) && argCount <= (definition.maxArgs ?? Number.POSITIVE_INFINITY);
  },
};
