// The defined names a formula on one sheet sees, with the engine's functions as the registry holds them.

import { isCircularName, nameScopeFor, type NameScope } from "./definedNameExpansion";
import type { DefinedName, NamedSheet } from "./definedNames";
import { functionRegistry } from "./registry";

const REGISTERED_FUNCTIONS = {
  isBuiltIn: (name: string): boolean => functionRegistry.isBuiltIn(name),
  isFunctionName: (name: string): boolean => functionRegistry.hasFunction(name),
};

/** What a formula on `sheetName` of `sheets` expands its names with, or null when the workbook defines none. */
export const sheetNameScope = (sheets: readonly NamedSheet[], sheetName: string): NameScope | null => nameScopeFor(sheets, sheetName, REGISTERED_FUNCTIONS);

/** Whether `defined`, a name of `sheets`, reaches itself other than as a named LAMBDA calling itself. */
export function isCircularIn(sheets: readonly NamedSheet[], defined: DefinedName): boolean {
  const scope = sheetNameScope(sheets, defined.sheet);
  return scope !== null && isCircularName(defined, scope);
}
