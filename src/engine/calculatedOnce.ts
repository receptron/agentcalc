/** One argument calculated once within one call: a reader that checks its value and a reader that then
 *  converts it share a single calculation, so a draw (`RAND()`) is checked and read from one value. */

import type { FunctionContext } from "./registry";
import type { CellValue } from "./types";

type Outcome = { readonly value: CellValue } | { readonly failure: unknown };

const outcomeOf = (calculate: () => CellValue): Outcome => {
  try {
    return { value: calculate() };
  } catch (failure) {
    return { failure };
  }
};

/** `context`, with `arg` calculated at its first read: every later read of it answers that value, or throws
 *  that failure, again. Any other argument is calculated as `context` calculates it. */
export function calculatingOnce(context: FunctionContext, arg: string | undefined): FunctionContext {
  const held: { outcome?: Outcome } = {};
  const evaluateFormula = (formula: string): CellValue => {
    if (formula !== arg) return context.evaluateFormula(formula);
    held.outcome ??= outcomeOf(() => context.evaluateFormula(formula));
    if ("failure" in held.outcome) throw held.outcome.failure;
    return held.outcome.value;
  };
  return { ...context, evaluateFormula };
}
