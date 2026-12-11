/**
 * A workbook's own JavaScript functions, run in QuickJS: `@gui-chat-plugin/spreadsheet/engine/custom-functions`.
 * Its own entry, so the engine entry carries no QuickJS. Recorded in docs/engine.api.md with the engine's.
 */

import { calculateWith as calculateWithSet, loadCustomFunctions as loadSet, type CustomFunctionSet } from "./customFunctions";
import type { CustomFunctionProblem } from "./customFunctionSpecs";

export type { CustomFunctionProblem, CustomFunctionSpec } from "./customFunctionSpecs";

/** A workbook's functions, loaded: what could not be used and why, and the QuickJS memory to free when done. */
export interface CustomFunctions {
  readonly problems: readonly CustomFunctionProblem[];
  dispose(): void;
}

// What each loaded set holds beyond its public face, which callers never reach into.
const loadedSets = new WeakMap<CustomFunctions, CustomFunctionSet>();

/** The functions `sheets` define (each sheet's optional `functions`, a list of {@link CustomFunctionSpec}). */
export async function loadCustomFunctions(sheets: readonly { functions?: unknown }[]): Promise<CustomFunctions> {
  const set = await loadSet(sheets);
  // A handle of its own, so a caller cannot reach the definitions behind it.
  const functions: CustomFunctions = Object.freeze({ problems: set.problems, dispose: () => set.dispose() });
  loadedSets.set(functions, set);
  return functions;
}

/** `calculate`'s answer with `functions` callable from formulas: `calculateWith(functions, () => calculateWorkbook(sheets))`. */
export function calculateWith<T>(functions: CustomFunctions, calculate: () => T): T {
  const set = loadedSets.get(functions);
  if (set === undefined) throw new TypeError("calculateWith takes the functions loadCustomFunctions answered");
  return calculateWithSet(set, calculate);
}
