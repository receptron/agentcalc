/**
 * A workbook's own JavaScript functions, run in QuickJS: `agentcalc/custom-functions`.
 * Its own entry, so the engine entry carries no QuickJS. Recorded in docs/engine.api.md with the engine's.
 *
 * @module agentcalc/custom-functions
 */

import { calculateWith as calculateWithSet, loadCustomFunctions as loadSet, type CustomFunctionSet } from "./customFunctions";
import type { CustomFunctionProblem } from "./customFunctionSpecs";

export type { CustomFunctionProblem, CustomFunctionSpec } from "./customFunctionSpecs";

/** A workbook's functions, loaded: what could not be used and why, and the QuickJS memory to free when done. */
export interface CustomFunctions {
  /** The definitions that could not be loaded, and why. An entry not shaped like a {@link CustomFunctionSpec} (no `body`, say) is skipped without a problem. */
  readonly problems: readonly CustomFunctionProblem[];
  /** Frees the QuickJS memory the functions hold; call it once the calculations that use them are done. */
  dispose(): void;
}

// What each loaded set holds beyond its public face, which callers never reach into.
const loadedSets = new WeakMap<CustomFunctions, CustomFunctionSet>();

/**
 * Loads the functions `sheets` define (each sheet's optional `functions`, a list of {@link CustomFunctionSpec}).
 *
 * @param sheets - The workbook's sheets.
 * @returns The loaded functions, for {@link calculateWith}; call `dispose()` when done.
 *
 * @example
 * ```ts
 * import { calculateWorkbook } from "agentcalc";
 * import { calculateWith, loadCustomFunctions } from "agentcalc/custom-functions";
 *
 * const sheets = [{ name: "S", data: [[{ v: "=DOUBLE.IT(21)" }]], functions: [{ name: "DOUBLE.IT", params: ["x"], body: "return x * 2;" }] }];
 * const functions = await loadCustomFunctions(sheets);
 * const [sheet] = calculateWith(functions, () => calculateWorkbook(sheets)); // sheet.data[0][0] is 42
 * functions.dispose();
 * ```
 */
export async function loadCustomFunctions(sheets: readonly { functions?: unknown }[]): Promise<CustomFunctions> {
  const set = await loadSet(sheets);
  // A handle of its own, so a caller cannot reach the definitions behind it.
  const functions: CustomFunctions = Object.freeze({ problems: set.problems, dispose: () => set.dispose() });
  loadedSets.set(functions, set);
  return functions;
}

/**
 * Runs `calculate` with `functions` callable from formulas: `calculateWith(functions, () => calculateWorkbook(sheets))`.
 * `calculate` must calculate synchronously: the functions are callable only until it returns, so a calculation after an `await` in an async `calculate` answers `#NAME?` for them.
 *
 * @param functions - What {@link loadCustomFunctions} answered.
 * @param calculate - The calculation to run synchronously, such as a call of `calculateWorkbook`.
 * @returns What `calculate` returns.
 * @throws TypeError when `functions` did not come from `loadCustomFunctions`.
 */
export function calculateWith<T>(functions: CustomFunctions, calculate: () => T): T {
  const set = loadedSets.get(functions);
  if (set === undefined) throw new TypeError("calculateWith takes the functions loadCustomFunctions answered");
  return calculateWithSet(set, calculate);
}
