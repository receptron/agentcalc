/**
 * The window argument of FIRWIN, WELCH, CSD, COHERENCE and WINDOW: a name scipy's get_window knows, in any
 * case, or a number read as Kaiser's β, as get_window reads a float.
 */

import { requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { isLeftOut, type Read } from "./table-args";
import { WINDOW_NAMES, type WindowChoice } from "./window-math";

/** The window at `at`: `fallback` when left out, #NUM! for a number that is not finite, #VALUE! for another word. */
export function windowArg(args: string[], context: FunctionContext, at: number, fallback: WindowChoice): Read<WindowChoice> {
  if (isLeftOut(args, at)) return fallback;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "number") return Number.isFinite(value) ? { kaiser: value } : NUM_ERROR;
  return (typeof value === "string" ? WINDOW_NAMES.find((name) => name === value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}
