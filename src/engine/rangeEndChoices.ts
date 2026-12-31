/**
 * A formula that is one range ending at a choosing call which surely passes a cell (`=IFERROR(A3,A1):A2`,
 * `=A2:IF(TRUE,A1,A3)`): the evaluator replaces such a call by the cell it passes (choiceRanges.ts), so the range
 * spills, which the call's text alone does not say to the spill-candidate scan. Only forms whose call answers a written
 * cell whatever the cells hold are read so, so the scan never waits for a table that does not come.
 */

import { blankedLiterals } from "./percentOperator";
import { closingBracket, closingBrackets } from "./referenceCalls";

const PLAIN_CELL = /^\$?[A-Z]{1,3}\$?[1-9]\d*$/i;
const CALL = /^(IF|IFERROR|IFNA|CHOOSE)\((.*)\)$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const WHOLE_NUMBER = /^\d+$/;

/** Whether `formula`, its leading `=` dropped, is one range, perhaps bracketed, of two ends each a plain cell or a call
 *  that surely passes one (`passedCells`), one of them such a call, over several cells whichever cell the calls pass. */
export function isSureRangeEndFormula(formula: string): boolean {
  const ends = topLevelRangeEnds(withoutGroups(formula.trim()));
  if (ends === null || !ends.some((end) => CALL.test(withoutGroups(end)))) return false;
  const [first, second] = ends.map(cellsPassed);
  // A range over one cell answers that cell's value, no table.
  return first !== null && second !== null && first.every((left) => second.every((right) => left !== right));
}

/** The cells the range end `end` may stand for, `$` dropped and upper-cased: itself where it is a plain cell, each cell a
 *  call that surely passes one may pass (`passedCells`); null for any other end. */
function cellsPassed(end: string): string[] | null {
  const cells = PLAIN_CELL.test(end) ? [end] : passedCells(withoutGroups(end));
  return cells?.map((cell) => cell.replaceAll("$", "").toUpperCase()) ?? null;
}

/** `text` without the brackets that wrap it whole, found in one pass over it. */
function withoutGroups(text: string): string {
  const closes = closingBrackets(blankedLiterals(text));
  const depth = { value: 0 };
  while (text[depth.value] === "(" && closes[depth.value] === text.length - 1 - depth.value) depth.value += 1;
  return text.slice(depth.value, text.length - depth.value);
}

/** The two ends of `text` split at its one range operator outside any bracket, or null for none or several. */
function topLevelRangeEnds(text: string): [string, string] | null {
  const blanked = blankedLiterals(text);
  const depth = { value: 0 };
  const colons = Array.from(blanked).flatMap((char, at) => {
    depth.value += char === "(" ? 1 : char === ")" ? -1 : 0;
    return char === ":" && depth.value === 0 ? [at] : [];
  });
  const [colon] = colons;
  if (colons.length !== 1 || colon === undefined) return null;
  return [text.slice(0, colon).trim(), text.slice(colon + 1).trim()];
}

/** The cells the whole call `text`, its name against its bracket, may answer whatever the cells hold: either cell of a
 *  catcher of two cells, the chosen cell of an IF decided by a written logical or number or of a CHOOSE by a written
 *  index in range; null for any other call. */
function passedCells(text: string): string[] | null {
  const match = CALL.exec(text);
  if (match === null || closingBracket(blankedLiterals(text), text.indexOf("(")) !== text.length - 1) return null;
  const args = (match[2] ?? "").split(",").map((arg) => arg.trim());
  return args.some((arg) => /[()"']/.test(arg)) ? null : chosenCells((match[1] ?? "").toUpperCase(), args);
}

/** The arguments `name` called with `args` may answer, where each is surely a plain cell; else null. */
function chosenCells(name: string, args: readonly string[]): string[] | null {
  const [decider = "", ...rest] = args;
  if (name === "IFERROR" || name === "IFNA") return args.length === 2 && args.every((arg) => PLAIN_CELL.test(arg)) ? [...args] : null;
  if (!rest.every((arg) => PLAIN_CELL.test(arg))) return null;
  const chosen = name === "CHOOSE" ? chosenByIndex(decider, rest) : chosenByCondition(decider, rest);
  return chosen === null ? null : [chosen];
}

/** The choice a CHOOSE indexed by `index` answers, where it is a written whole number in range; else null. */
const chosenByIndex = (index: string, choices: readonly string[]): string | null => (WHOLE_NUMBER.test(index) ? (choices[Number(index) - 1] ?? null) : null);

/** The branch an IF of `condition` answers, where it is a written logical or whole number and the branch is written; else null. */
function chosenByCondition(condition: string, branches: readonly string[]): string | null {
  if (branches.length < 1 || branches.length > 2) return null;
  const holds = LOGICAL.test(condition) ? condition.toUpperCase() === "TRUE" : WHOLE_NUMBER.test(condition) ? Number(condition) !== 0 : null;
  return holds === null ? null : ((holds ? branches[0] : branches[1]) ?? null);
}
