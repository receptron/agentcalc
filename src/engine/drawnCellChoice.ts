/**
 * A choosing call that, deciding by one draw, always answers one of the cells written in it, never failing and never
 * running out of arms. Only these are permitted, and nothing else:
 * - IF of three arguments, the first a drawn comparison, the other two cells (a cell is one on this sheet within
 *   Excel's grid);
 * - IFS whose conditions are drawn comparisons but the last, which is TRUE, each value a cell;
 * - CHOOSE whose index is RANDBETWEEN of two whole numbers from 1 to its count of cells, each choice a cell;
 * - SWITCH of a drawn comparison or RANDBETWEEN of two whole numbers, with a default, each value written as a number
 *   or logical and each result and the default a cell.
 * A drawn comparison is RAND() or RANDBETWEEN of two ordered whole numbers beside a comparison operator and a written
 * number, either way round, with no space inside. No call takes more arguments than SWITCH may. Pure: reads text only.
 */

import { wholeCall } from "./heldDecisions";
import { isOnExcelGrid } from "./excelGrid";

const CELL = /^\$?[A-Z]{1,3}\$?[1-9]\d*$/i;
// Digits are capped so every written number and bound is a finite double read exactly as written.
const DRAW = String.raw`(?:RAND\(\)|RANDBETWEEN\(\d{1,9},\d{1,9}\))`;
const NUMBER = String.raw`\d{1,15}(?:\.\d{1,15})?`;
const COMPARISON = String.raw`(?:<=|>=|<>|<|>|=)`;
const DRAWN_COMPARISON = new RegExp(`^(?:(${DRAW})${COMPARISON}${NUMBER}|${NUMBER}${COMPARISON}(${DRAW}))$`, "i");
const DRAWN_WHOLE = /^RANDBETWEEN\((\d{1,9}),(\d{1,9})\)$/i;
const CASE_VALUE = new RegExp(`^(?:${NUMBER}|TRUE|FALSE)$`, "i");
const PAIR = 2;
// SWITCH's limit, one below CHOOSE's: past its own limit a call fails.
const MOST_ARGUMENTS = 254;

/** Whether the argument `text` is one cell of this sheet on Excel's grid, spaces around it aside. */
const isCell = (text: string): boolean => CELL.test(text.trim()) && isOnExcelGrid(text.trim());

/** Whether `text` is RANDBETWEEN of two whole numbers, the first at least `low`, the second at most `high`, and the
 *  first no more than the second, spaces around it aside. */
function drawsWholeWithin(text: string, low: number, high: number): boolean {
  const match = DRAWN_WHOLE.exec(text.trim());
  const [first, last] = [Number(match?.[1]), Number(match?.[2])];
  return match !== null && first >= low && first <= last && last <= high;
}

/** Whether `text` is RAND() or an ordered RANDBETWEEN compared with a written number, either way round, written with
 *  no space inside: a space may split a token the evaluator reads otherwise (`RAND ()`). */
function isDrawnComparison(text: string): boolean {
  const match = DRAWN_COMPARISON.exec(text.trim());
  const draw = match?.[1] ?? match?.[2] ?? "";
  return match !== null && (/^RAND\(\)$/i.test(draw) || drawsWholeWithin(draw, 0, Number.MAX_SAFE_INTEGER));
}

/** Whether the IFS arguments `args` pair drawn comparisons with cells, the last condition TRUE. */
function isDrawnIfs(args: readonly string[]): boolean {
  if (args.length < PAIR || args.length % PAIR !== 0) return false;
  const lastCondition = args.length - PAIR;
  return args.every((arg, at) => {
    if (at % PAIR === 1) return isCell(arg);
    return at === lastCondition ? arg.trim().toUpperCase() === "TRUE" : isDrawnComparison(arg);
  });
}

/** Whether the SWITCH arguments `args` switch on a draw, with written case values, cell results and a cell default. */
function isDrawnSwitch(args: readonly string[]): boolean {
  const [expression = "", ...rest] = args;
  if (rest.length < PAIR + 1 || rest.length % PAIR !== 1) return false;
  const drawn = isDrawnComparison(expression) || drawsWholeWithin(expression, 0, Number.MAX_SAFE_INTEGER);
  return drawn && rest.every((arg, at) => (at % PAIR === 0 && at < rest.length - 1 ? CASE_VALUE.test(arg.trim()) : isCell(arg)));
}

/** Whether `call` is one of the permitted choosing calls, always answering one of its written cells. */
export function choosesDrawnCell(call: string): boolean {
  const parts = wholeCall(call);
  if (parts === null || parts.args.length > MOST_ARGUMENTS) return false;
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
