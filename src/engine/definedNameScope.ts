// The defined names a formula on one sheet sees, with the engine's functions as the registry holds them.

import { nameScopeFor, type NameScope } from "./definedNameExpansion";
import type { NamedSheet } from "./definedNames";
import { functionRegistry } from "./registry";

const REGISTERED_FUNCTIONS = {
  isBuiltIn: (name: string): boolean => functionRegistry.isBuiltIn(name),
  isFunctionName: (name: string): boolean => functionRegistry.hasFunction(name),
};

/** What a formula on `sheetName` of `sheets` expands its names with, or null when the workbook defines none. */
export const sheetNameScope = (sheets: readonly NamedSheet[], sheetName: string): NameScope | null => nameScopeFor(sheets, sheetName, REGISTERED_FUNCTIONS);
