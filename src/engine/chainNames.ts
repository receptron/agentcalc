// What the registry knows of a name, as a scan of a cell's formula for chosen range chains reads it.

import { functionRegistry } from "./registry";
import { REGISTERED_BUILT_INS } from "./registeredBuiltIns";
import type { FunctionNames } from "./chosenRangeChainReaders";

// A database function evaluates its criteria cells' formulas once per record, out of sight of the cell's formula.
export const CHAIN_NAMES: FunctionNames = {
  isBuiltIn: REGISTERED_BUILT_INS.isBuiltIn,
  isFunction: (name: string): boolean => functionRegistry.get(name) !== undefined,
};
