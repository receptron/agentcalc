/**
 * XLOOKUP reads its if_not_found only when nothing matches. A cell's formula whose XLOOKUP surely finds its value has a
 * drawing one-cell OFFSET written as that fallback replaced by the OFFSET's base before anything reads ahead, so the
 * unread fallback draws nothing. Only a shape whose lookup and fallback are decided without a draw or a reference read
 * ahead is taken; any other formula is left as written. Pure: the bracket closing and the lookup are injected.
 */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { enclosingCalls, namesPieceByPieceCall } from "./pieceByPieceCalls";
import { isOneCellReference } from "./functions/table-args";
import { isSoleReference } from "./spillCandidate";
import { besideRangeOperator } from "./rangeOperandValues";

const XLOOKUP_ARGUMENTS_WITH_FALLBACK = 4;
const XLOOKUP_CALL = /(?<![\w.$])XLOOKUP\s*\(/gi;
const OFFSET_CALL = /^OFFSET\s*\(/i;
const LITERAL_VALUE = /^(?:[+-]?(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?|"_*"|TRUE|FALSE)$/i;
const ONE_WRITTEN_CELL = /^(?:[^!:]+!)?\$?[A-Z]+\$?\d+$/i;
const DRAW = /\bRAND(?:BETWEEN)?\s*\(/i;
const DRAW_OR_NUMBER = /\bRAND\s*\(\s*\)|\bRANDBETWEEN\s*\(|(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/gi;
const ARITHMETIC_LEFT = /^[\s+\-*/^(),]*$/;

/** What the rewriting reads with: the `)` closing the `(` at `open` of literal-blanked text (or -1), whether a
 *  reference holds only values written in the sheet (no formula, no blank), and whether XLOOKUP with these arguments
 *  finds its lookup value. */
export interface FallbackReading {
  readonly closeOf: (blanked: string, open: number) => number;
  readonly holdsWrittenValues: (reference: string) => boolean;
  readonly finds: (args: string[]) => boolean;
}

/** Whether `text` names one cell as written, not a range of one cell such as a bounded `B:B`. */
const isOneWrittenCell = (text: string): boolean => ONE_WRITTEN_CELL.test(text) && isOneCellReference(text);

/** Whether a displacement is built of numbers, arithmetic, RAND and RANDBETWEEN alone: no reference, no name. */
const isArithmeticOfDraws = (text: string): boolean => text !== "" && ARITHMETIC_LEFT.test(text.replace(DRAW_OR_NUMBER, ""));

/** The base of `text` when it is an OFFSET of one written cell by drawn displacements (no height or width), else null. */
function drawnOffsetBase(text: string, reading: FallbackReading): string | null {
  const open = text.indexOf("(");
  if (!OFFSET_CALL.test(text) || reading.closeOf(blankedLiterals(text), open) !== text.length - 1) return null;
  const [base = "", rows = "", cols = "", ...rest] = parseFunctionArgs(text.slice(open + 1, -1)).map((arg) => arg.trim());
  if (rest.length > 0 || !isOneWrittenCell(base)) return null;
  return isArithmeticOfDraws(rows) && isArithmeticOfDraws(cols) && DRAW.test(`${rows},${cols}`) ? base : null;
}

/** Whether XLOOKUP's lookup value is a literal or one written cell, its lookup and return arrays written references,
 *  and every cell its search reads holds a value written in the sheet, so searching ahead calculates nothing. */
function looksUpOneValueInRanges([value = "", lookup = "", returned = ""]: string[], reading: FallbackReading): boolean {
  const [cell, lookupArray, returnArray] = [value.trim(), lookup.trim(), returned.trim()];
  const valueIsWritten = LITERAL_VALUE.test(blankedLiterals(cell)) || (isOneWrittenCell(cell) && reading.holdsWrittenValues(cell));
  return valueIsWritten && [lookupArray, returnArray].every((array) => isSoleReference(array) && reading.holdsWrittenValues(array));
}

/** The arguments of the XLOOKUP call written as `text`, its fallback as its base, when it holds an unread drawing
 *  fallback; else null. */
function withFallbackAsBase(text: string, reading: FallbackReading): string[] | null {
  const args = parseFunctionArgs(text);
  if (args.length !== XLOOKUP_ARGUMENTS_WITH_FALLBACK) return null;
  const base = drawnOffsetBase(args[XLOOKUP_ARGUMENTS_WITH_FALLBACK - 1]?.trim() ?? "", reading);
  if (base === null || !looksUpOneValueInRanges(args, reading) || !reading.finds(args.slice(0, XLOOKUP_ARGUMENTS_WITH_FALLBACK - 1))) return null;
  return [...args.slice(0, XLOOKUP_ARGUMENTS_WITH_FALLBACK - 1), base];
}

/** `formula` (a cell's whole formula) with the call at `start`, opened at `open`, rewritten when it is an XLOOKUP
 *  standing in no call and beside no range operator whose drawing fallback goes unread. */
function rewrittenAt(formula: string, start: number, open: number, reading: FallbackReading): string {
  const blanked = blankedLiterals(formula);
  const close = reading.closeOf(blanked, open);
  const inCall = enclosingCalls(blanked, start).some((name) => name !== "");
  if (close === -1 || inCall || besideRangeOperator(formula, start, close + 1)) return formula;
  const args = withFallbackAsBase(formula.slice(open + 1, close), reading);
  return args === null ? formula : `${formula.slice(0, open + 1)}${args.join(",")}${formula.slice(close)}`;
}

/** A cell's whole formula with each unread drawing fallback of an XLOOKUP that finds its value written as its base;
 *  a formula naming a choosing call or LET is left as written, its pieces read in their turn. */
export function withUnreadFallbacksAsBase(formula: string, reading: FallbackReading): string {
  const blanked = blankedLiterals(formula);
  if (namesPieceByPieceCall(blanked)) return formula;
  const starts = [...blanked.matchAll(XLOOKUP_CALL)];
  return starts.reduceRight((text, match) => rewrittenAt(text, match.index, match.index + match[0].length - 1, reading), formula);
}
