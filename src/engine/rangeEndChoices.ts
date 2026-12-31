/**
 * A formula that is one range ending at an `IF` or `CHOOSE` decided by a written value (`=IF(TRUE,A1):A2`,
 * `=A3:CHOOSE(2,A1,A2)`): the evaluator replaces such a call by the cell it chooses (choiceRanges.ts), so the range
 * spills, which the call's text alone does not say to the spill-candidate scan. The grammar is what is permitted, not
 * what is refused: any other text, catchers included, which may pass an error and no reference, reads as on main.
 */

import { closingBrackets } from "./referenceCalls";
import { isGridCellWord } from "./excelGrid";
import { columnToIndex } from "./parser";

const CALL = /^(IF|CHOOSE)\(([^()"'@\s]*)\)$/i;
const CELL_PARTS = /^\$?([A-Z]+)\$?(\d+)$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const WHOLE_NUMBER = /^\d+$/;
// Quotes, `@`, whitespace and operators are outside the grammar.
const PERMITTED_TEXT = /^[A-Z0-9$:,()]*$/i;

/** Whether `source`, the formula as written without its leading `=`, is one range, perhaps bracketed, of two ends each
 *  a grid cell or an `IF`/`CHOOSE` call choosing one by a written value, perhaps bracketed, at least one such call, over
 *  two different cells. */
export function isSureRangeEndFormula(source: string): boolean {
  if (!PERMITTED_TEXT.test(source)) return false;
  const ends = topLevelRangeEnds(withoutGroups(source));
  if (ends === null) return false;
  const [first, second] = ends.map((end) => withoutGroups(end));
  if (first === undefined || second === undefined || !(CALL.test(first) || CALL.test(second))) return false;
  const [from, to] = [cellOfEnd(first), cellOfEnd(second)];
  return from !== null && to !== null && !sameCell(from, to);
}

/** The cell the range end `end` stands for: itself where it is a grid cell, the cell its call chooses; else null. */
function cellOfEnd(end: string): string | null {
  return isGridCellWord(end) ? end : chosenCell(end);
}

/** Whether two grid cells name the same cell, whatever their anchors, case or leading zeros. */
function sameCell(left: string, right: string): boolean {
  const [, leftColumn = "", leftRow = ""] = CELL_PARTS.exec(left) ?? [];
  const [, rightColumn = "", rightRow = ""] = CELL_PARTS.exec(right) ?? [];
  return columnToIndex(leftColumn.toUpperCase()) === columnToIndex(rightColumn.toUpperCase()) && Number(leftRow) === Number(rightRow);
}

/** `text` without the brackets that wrap it whole, found in one pass over it. */
function withoutGroups(text: string): string {
  const closes = closingBrackets(text);
  const depth = { value: 0 };
  while (text[depth.value] === "(" && closes[depth.value] === text.length - 1 - depth.value) depth.value += 1;
  return text.slice(depth.value, text.length - depth.value);
}

/** The two ends of `text` split at its one range operator outside any bracket, or null for none or several. */
function topLevelRangeEnds(text: string): [string, string] | null {
  const depth = { value: 0 };
  const colons = Array.from(text).flatMap((char, at) => {
    depth.value += char === "(" ? 1 : char === ")" ? -1 : 0;
    return char === ":" && depth.value === 0 ? [at] : [];
  });
  const [colon] = colons;
  if (colons.length !== 1 || colon === undefined) return null;
  return [text.slice(0, colon), text.slice(colon + 1)];
}

/** The grid cell the whole call `text` chooses by a written value: an IF by a logical or whole number, a CHOOSE by a
 *  whole number in range, every choice a grid cell; else null. */
function chosenCell(text: string): string | null {
  const match = CALL.exec(text);
  if (match === null) return null;
  const [decider = "", ...choices] = (match[2] ?? "").split(",");
  if (choices.length === 0 || !choices.every((choice) => isGridCellWord(choice))) return null;
  return (match[1] ?? "").toUpperCase() === "CHOOSE" ? chosenByIndex(decider, choices) : chosenByCondition(decider, choices);
}

/** The written whole number `text`, where it is one held exactly; else null. */
function wholeNumber(text: string): number | null {
  const value = Number(text);
  return WHOLE_NUMBER.test(text) && Number.isSafeInteger(value) ? value : null;
}

/** The choice a CHOOSE indexed by `index` answers, where it is a written whole number in range; else null. */
function chosenByIndex(index: string, choices: readonly string[]): string | null {
  const at = wholeNumber(index);
  return at === null ? null : (choices[at - 1] ?? null);
}

/** The branch an IF of `condition` answers, where it is a written logical or whole number and the branch is written; else null. */
function chosenByCondition(condition: string, branches: readonly string[]): string | null {
  if (branches.length > 2) return null;
  const written = wholeNumber(condition);
  const holds = LOGICAL.test(condition) ? condition.toUpperCase() === "TRUE" : written === null ? null : written !== 0;
  return holds === null ? null : ((holds ? branches[0] : branches[1]) ?? null);
}
