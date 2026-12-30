// The built-ins as the registry tells them, for a pure rule that takes them injected.

import { functionRegistry } from "./registry";
import type { BuiltIns } from "./writtenValueChoice";

/** Whether `name` is a built-in, and whether it is registered to take `argCount` arguments. */
export const REGISTERED_BUILT_INS: Omit<BuiltIns, "readsRanges"> = {
  isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
  acceptsArgCount: (name, argCount) => {
    const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name.toUpperCase()) : undefined;
    return definition !== undefined && argCount >= (definition.minArgs ?? 0) && argCount <= (definition.maxArgs ?? Number.POSITIVE_INFINITY);
  },
};
