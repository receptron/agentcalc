/**
 * The workbook's iterative-calculation setting, as Excel's "Enable iterative calculation" holds it
 * (ECMA-376 CT_CalcPr `iterate`, `iterateCount`, `iterateDelta`), read from what a sheet stores.
 */
import { isRecord } from "./guards";

/** How a workbook with circular references iterates: at most `maxIterations` passes, stopping once no
 *  loop cell changes by more than `maxChange`. */
export interface IterationSettings {
  maxIterations: number;
  maxChange: number;
}

/** Excel's defaults, `iterateCount` and `iterateDelta`. */
export const DEFAULT_MAX_ITERATIONS = 100;
export const DEFAULT_MAX_CHANGE = 0.001;
/** The most iterations Excel's options accept. */
export const MAX_ITERATIONS_LIMIT = 32767;

/** What a sheet stores: `{ enabled, maxIterations?, maxChange? }`. */
export interface IterationSpec {
  enabled: boolean;
  maxIterations?: number;
  maxChange?: number;
}

const countOf = (value: unknown): number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_ITERATIONS_LIMIT ? value : DEFAULT_MAX_ITERATIONS;

const changeOf = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : DEFAULT_MAX_CHANGE);

/** The settings `stored` turns on, or null when it is off, absent or not a setting. A count outside
 *  Excel's range or a change that is not a number at least 0 falls back to Excel's default. */
export function readIterationSettings(stored: unknown): IterationSettings | null {
  if (!isRecord(stored) || stored["enabled"] !== true) return null;
  return { maxIterations: countOf(stored["maxIterations"]), maxChange: changeOf(stored["maxChange"]) };
}

/** The workbook's settings: those of the first sheet that stores one, since Excel keeps one per workbook. */
export function workbookIterationSettings(sheets: readonly { iterativeCalculation?: unknown }[]): IterationSettings | null {
  const holder = sheets.find((sheet) => sheet.iterativeCalculation !== undefined);
  return holder ? readIterationSettings(holder.iterativeCalculation) : null;
}
