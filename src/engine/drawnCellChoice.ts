/**
 * A choosing call that, deciding by one draw, always answers one of the cells written in it, never failing and never
 * running out of arms. Only these are permitted, and nothing else:
 * - IF of three arguments, the first a drawn comparison, the other two cells (a cell is one on this sheet within
 *   Excel's grid);
 * - IFS whose conditions are drawn comparisons but the last, which is TRUE, each value a cell;
 * - CHOOSE whose index is RANDBETWEEN of two whole numbers from 1 to its count of cells, each choice a cell;
 * - SWITCH of a drawn comparison or RANDBETWEEN of two whole numbers, with a default, each value written as a number
 *   or logical and each result and the default a cell.
 * A drawn comparison is RAND() or RANDBETWEEN of two whole numbers beside a comparison operator and a written number,
 * either way round. Pure: reads text only.
 */

import { wholeCall } from "./heldDecisions";
import { isOnExcelGrid } from "./excelGrid";

const CELL = /^\$?[A-Z]{1,3}\$?[1-9]\d*$/i;
const DRAW = String.raw`(?:RAND\(\)|RANDBETWEEN\(\d+,\d+\))`;
const NUMBER = String.raw`\d+(?:\.\d+)?`;
const COMPARISON = String.raw`(?:<=|>=|<>|<|>|=)`;
const DRAWN_COMPARISON = new RegExp(`^(?:${DRAW}${COMPARISON}${NUMBER}|${NUMBER}${COMPARISON}${DRAW})$`, "i");
const DRAWN_WHOLE = /^RANDBETWEEN\((\d+),(\d+)\)$/i;
const CASE_VALUE = /^(?:\d+(?:\.\d+)?|TRUE|FALSE)$/i;
const PAIR = 2;

/** `text` with its spaces taken out, as a decider is compared. */
const tight = (text: string): string => text.replace(/\s+/g, "");

/** Whether `text` is one cell of this sheet on Excel's grid. */
const isCell = (text: string): boolean => CELL.test(text.trim()) && isOnExcelGrid(text.trim());
const isDrawnComparison = (text: string): boolean => DRAWN_COMPARISON.test(tight(text));

/** Whether `text` is RANDBETWEEN of two whole numbers, the first at least `low`, the second at most `high`. */
function drawsWholeWithin(text: string, low: number, high: number): boolean {
  const match = DRAWN_WHOLE.exec(tight(text));
  const [first, last] = [Number(match?.[1]), Number(match?.[2])];
  return match !== null && first >= low && first <= last && last <= high;
}

/** Whether the IFS arguments `args` pair drawn comparisons with cells, the last condition TRUE. */
function isDrawnIfs(args: readonly string[]): boolean {
  if (args.length < PAIR || args.length % PAIR !== 0) return false;
  const lastCondition = args.length - PAIR;
  return args.every((arg, at) => {
    if (at % PAIR === 1) return isCell(arg);
    return at === lastCondition ? tight(arg).toUpperCase() === "TRUE" : isDrawnComparison(arg);
  });
}

/** Whether the SWITCH arguments `args` switch on a draw, with written case values, cell results and a cell default. */
function isDrawnSwitch(args: readonly string[]): boolean {
  const [expression = "", ...rest] = args;
  if (rest.length < PAIR + 1 || rest.length % PAIR !== 1) return false;
  const drawn = isDrawnComparison(expression) || drawsWholeWithin(expression, 0, Number.MAX_SAFE_INTEGER);
  return drawn && rest.every((arg, at) => (at % PAIR === 0 && at < rest.length - 1 ? CASE_VALUE.test(tight(arg)) : isCell(arg)));
}

/** Whether `call` is one of the permitted choosing calls, always answering one of its written cells. */
export function choosesDrawnCell(call: string): boolean {
  const parts = wholeCall(call);
  if (parts === null) return false;
  const [first = "", ...rest] = parts.args;
  switch (parts.name) {
    case "IF":
      return rest.length === PAIR && isDrawnComparison(first) && rest.every(isCell);
    case "IFS":
      return isDrawnIfs(parts.args);
    case "CHOOSE":
      return rest.length > 0 && rest.every(isCell) && drawsWholeWithin(first, 1, rest.length);
    case "SWITCH":
      return isDrawnSwitch(parts.args);
    default:
      return false;
  }
}
