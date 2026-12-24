/**
 * A reference to a sheet the workbook lacks, standing alone as an operand of an operator expression as the formula
 * writes it: its #REF! is that expression's error whichever side of an operator it stands, as an argument a call always
 * reads is (missingSheetPrecedence.ts). The expression is the cell's whole formula, a call's argument (a LET or LAMBDA
 * body included) or a bracketed group; a group that is itself such an expression counts as that operand too. Only that
 * form counts, perhaps in brackets: one sheet named once, a cell, range, column or row on the grid, written without
 * spaces. Anything else keeps the first error in turn.
 */

import { invalidRefError, isFormulaError } from "./formulaError";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { MISSING_SHEET_CALL } from "./boundNames";
import { isOnExcelGrid } from "./excelGrid";
import { sheetNameMatching, unquotedSheetName } from "./sheetNames";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { isSpreadsheetErrorValue, REF_ERROR, SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";

const OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">"]);
const CLOSER_OF: Readonly<Record<string, string>> = { "(": ")", "{": "}" };
const ARGUMENT_SEPARATOR = ",";

interface Operand {
  readonly pieces: string[];
  /** Whether it starts its expression or follows a whole value, signs passed over, so no other operator binds it. */
  readonly afterValue: boolean;
  /** How many bracketed parts it holds, and the missing reference the last of them is, if it is a group that is one. */
  groups: number;
  groupMissing: string | undefined;
  /** The expressions of the groups in it to answer ahead, unless the expression around answers for them. */
  readonly pending: Span[];
}

interface Slot {
  /** Where the expression starts among the tokens. */
  readonly start: number;
  readonly operands: Operand[];
  last: FormulaToken | undefined;
}

type FrameKind = "formula" | "call" | "group" | "constant";

interface Span {
  readonly start: number;
  readonly end: number;
}

interface Frame {
  readonly kind: FrameKind;
  readonly closer: string;
  slot: Slot;
  slots: number;
  /** The missing reference its first expression stands for. */
  missing: string | undefined;
  /** A group's own expressions to answer ahead, and those of the groups standing for a reference in it: left to the
   *  expression around the group when the group stands for one. */
  readonly own: Span[];
  readonly held: Span[];
}

interface Reading {
  readonly frames: Frame[];
  readonly ahead: Span[];
  broken: boolean;
  /** The last token read that is not a space. */
  previous: FormulaToken | undefined;
}

const VALUE_KINDS = new Set(["word", "number", "text", "error"]);
const VALUE_CLOSERS = new Set([")", "}", "%"]);

/** Whether `token` can end a whole value: a name, number, text, error, closing bracket or percent. */
const endsValue = (token: FormulaToken | undefined): boolean => token !== undefined && (VALUE_KINDS.has(token.kind) || VALUE_CLOSERS.has(token.text));

const newOperand = (afterValue: boolean): Operand => ({ pieces: [], afterValue, groups: 0, groupMissing: undefined, pending: [] });
const newSlot = (start: number): Slot => ({ start, operands: [newOperand(true)], last: undefined });
const newFrame = (kind: FrameKind, closer: string, start: number): Frame => ({
  kind,
  closer,
  slot: newSlot(start),
  slots: 0,
  missing: undefined,
  own: [],
  held: [],
});

/** The operand an operator after `slot` starts. */
function nextOperand(slot: Slot): Operand {
  const current = slot.operands.at(-1);
  const onlySigns = current !== undefined && current.groups === 0 && current.pieces.join("").trim() === "";
  return newOperand(endsValue(slot.last) || (onlySigns && current.afterValue));
}

/** `slot` after `token` outside every bracket of it: an operator starts a new operand. */
function stepSlot(slot: Slot, token: FormulaToken): void {
  if (token.kind === "other" && OPERATORS.has(token.text)) slot.operands.push(nextOperand(slot));
  else slot.operands.at(-1)?.pieces.push(token.text);
  if (token.text.trim() !== "") slot.last = token;
}

// A reference as Excel writes one: one sheet named once, then a cell, a range of cells, columns or rows, no spaces.
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const AREA = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+`;
// A quoted name holding `[` names another workbook, and one holding `:` a span of sheets.
const SHEET = String.raw`'(?:[^':[\]]|'')+'|${UNQUOTED_SHEET_NAME}`;
const ALONE = new RegExp(String.raw`^\s*((${SHEET})!(${AREA}))\s*$`, "u");

/** The reference `text` is, when it names a sheet not among `sheetNames` and lies on the grid. */
function missingReferenceAlone(text: string, sheetNames: readonly string[]): string | undefined {
  const [, reference, sheet = "", area = ""] = ALONE.exec(text) ?? [];
  if (reference === undefined) return undefined;
  const onGrid = area.split(":").every((part) => isOnExcelGrid(part.replaceAll("$", "")));
  return onGrid && sheetNameMatching(sheetNames, unquotedSheetName(sheet)) === null ? reference : undefined;
}

/** The missing reference `operand` stands for: one written alone, or a bracketed group standing for one. */
function operandMissing(operand: Operand, sheetNames: readonly string[]): string | undefined {
  if (!operand.afterValue) return undefined;
  const text = operand.pieces.join("");
  if (operand.groups === 0) return missingReferenceAlone(text, sheetNames);
  return operand.groups === 1 && text.trim() === "" ? operand.groupMissing : undefined;
}

type Fate = "dropped" | "held" | "answered";

/** What becomes of the expressions inside an operand: dropped where its expression answers for it, held by a group
 *  standing for its reference, answered ahead anywhere else. */
function fateOf(frame: Frame, counts: boolean, covered: boolean): Fate {
  if (!counts) return "answered";
  if (covered) return "dropped";
  return frame.kind === "group" ? "held" : "answered";
}

/** Ends the expression of `frame` before token `end`: one in a call or a group with an operator and a missing operand is
 *  answered ahead, which answers for the groups among its operands too; the formula's own is answered as a whole. */
function closeSlot(reading: Reading, frame: Frame, end: number, sheetNames: readonly string[]): void {
  const { operands, start } = frame.slot;
  const found = operands.map((operand) => operandMissing(operand, sheetNames));
  const missing = found.find((reference) => reference !== undefined);
  if (frame.slots === 0) frame.missing = missing;
  frame.slots += 1;
  const ahead = missing !== undefined && operands.length > 1 && (frame.kind === "call" || frame.kind === "group");
  operands.forEach((operand, at) => {
    const fate = fateOf(frame, found[at] !== undefined, ahead || frame.kind === "formula");
    if (fate !== "dropped") (fate === "held" ? frame.held : reading.ahead).push(...operand.pending);
  });
  if (ahead) (frame.kind === "group" ? frame.own : reading.ahead).push({ start, end });
}

/** Whether a `(` after `before` opens a call's arguments: it follows a name or a closing bracket. */
const opensCall = (before: FormulaToken | undefined): boolean => before !== undefined && (before.kind === "word" || before.text === ")");

/** The frame the opening bracket `text`, the token at `index`, starts inside `outer`; nothing inside an array constant
 *  is weighed. */
function openedFrame(reading: Reading, text: string, index: number, outer: Frame): Frame {
  const kind: FrameKind = outer.kind === "constant" || text === "{" ? "constant" : opensCall(reading.previous) ? "call" : "group";
  return newFrame(kind, CLOSER_OF[text] ?? "", index + 1);
}

/** Ends `frame` at its closing bracket, the token at `end`, and notes it in the operand of the frame around it. */
function closeFrame(reading: Reading, frame: Frame, end: number, sheetNames: readonly string[]): void {
  closeSlot(reading, frame, end, sheetNames);
  reading.frames.pop();
  const outer = reading.frames.at(-1);
  const operand = outer?.slot.operands.at(-1);
  if (outer === undefined || operand === undefined) return;
  const standsFor = frame.kind === "group" && frame.slots === 1 ? frame.missing : undefined;
  operand.groups += 1;
  operand.groupMissing = standsFor;
  // A union's pieces are no values, so only the groups inside them are answered ahead.
  if (standsFor === undefined) reading.ahead.push(...frame.held);
  else operand.pending.push(...frame.own, ...frame.held);
  outer.slot.last = { kind: "other", text: frame.closer };
}

/** `reading` after the token at `index`. */
function readToken(reading: Reading, tokens: readonly FormulaToken[], index: number, sheetNames: readonly string[]): Reading {
  const frame = reading.frames.at(-1);
  const token = tokens[index];
  if (reading.broken || frame === undefined || token === undefined) return reading;
  const opens = token.kind === "other" && CLOSER_OF[token.text] !== undefined;
  const closes = token.kind === "other" && (token.text === ")" || token.text === "}");
  if (opens) reading.frames.push(openedFrame(reading, token.text, index, frame));
  else if (closes) closeOrBreak(reading, frame, { text: token.text, index }, sheetNames);
  else if (token.text === ARGUMENT_SEPARATOR && frame.kind !== "formula" && frame.kind !== "constant") {
    closeSlot(reading, frame, index, sheetNames);
    frame.slot = newSlot(index + 1);
  } else stepSlot(frame.slot, token);
  if (token.text.trim() !== "") reading.previous = token;
  return reading;
}

/** Closes `frame` at the bracket `closing`, or marks the reading broken where that bracket does not close it. */
function closeOrBreak(reading: Reading, frame: Frame, closing: { text: string; index: number }, sheetNames: readonly string[]): void {
  if (frame.kind === "formula" || frame.closer !== closing.text) reading.broken = true;
  else closeFrame(reading, frame, closing.index, sheetNames);
}

/** Whether `token` holds a `[`: a structured reference, or another workbook's name quoted or not. */
const holdsBracket = (token: FormulaToken): boolean => (token.kind === "other" || token.kind === "sheet") && token.text.includes("[");

interface Weighed {
  readonly tokens: FormulaToken[];
  /** The formula's own missing operand, and the expressions inside it to answer ahead of their errors. */
  readonly missing: string | undefined;
  readonly ahead: readonly Span[];
}

const NOTHING_WEIGHED: Weighed = { tokens: [], missing: undefined, ahead: [] };

/** The formula `written` read for missing operands; nothing where its brackets do not pair, or where a structured
 *  reference's brackets could hold operator text. Pure. */
function weighed(written: string, sheetNames: readonly string[] | undefined): Weighed {
  if (sheetNames === undefined || !written.includes("!")) return NOTHING_WEIGHED;
  const tokens = formulaTokens(written, SPREADSHEET_ERRORS);
  if (tokens.some(holdsBracket)) return NOTHING_WEIGHED;
  const start: Reading = { frames: [newFrame("formula", "", 0)], ahead: [], broken: false, previous: undefined };
  const read = tokens.reduce((reading: Reading, _token, index) => readToken(reading, tokens, index, sheetNames), start);
  const [formula, ...open] = read.frames;
  if (read.broken || formula === undefined || open.length > 0) return NOTHING_WEIGHED;
  closeSlot(read, formula, tokens.length, sheetNames);
  return { tokens, missing: formula.missing, ahead: read.ahead };
}

/** The first operand of the formula `written` that is nothing but a reference on a sheet not among `sheetNames`, or a
 *  bracketed expression with such an operand. Pure. */
export const missingSheetOperand = (written: string, sheetNames: readonly string[] | undefined): string | undefined => weighed(written, sheetNames).missing;

const AHEAD_START = `${MISSING_SHEET_CALL}(`;
const AHEAD_END = ")";

/** `sheetNames` when the formula `written` may be weighed: one holding a `[` outside its text is not, as a structured
 *  reference's brackets could hold operator text and the reading after tables are written no longer shows them. */
export const sheetNamesWeighed = (written: string, sheetNames: readonly string[] | undefined): readonly string[] | undefined =>
  formulaTokens(written, SPREADSHEET_ERRORS).some(holdsBracket) ? undefined : sheetNames;

/** The formula `text` with each call argument and bracketed expression inside it that has a missing operand written
 *  in SHEET.MISSING, which answers that #REF! in place of each error; one whose errors the expression around it already
 *  answers for is left to that. Pure. */
export function withMissingSheetOperandsAhead(text: string, sheetNames: readonly string[] | undefined): string {
  const { tokens, ahead } = weighed(text, sheetNames);
  if (ahead.length === 0) return text;
  const starts = new Set(ahead.map((span) => span.start));
  const ends = new Set(ahead.map((span) => span.end));
  return tokens.map((token, index) => `${ends.has(index) ? AHEAD_END : ""}${starts.has(index) ? AHEAD_START : ""}${token.text}`).join("");
}

/** `value`, an error as #REF!. */
export const asRefError = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? REF_ERROR : value);

/** The formula's answer, its errors (each one of a table) the #REF! of `missing` when that operand is on a missing sheet. */
export function answeredAheadOfMissingOperand<Answer extends { value: FormulaValue }>(missing: string | undefined, answer: () => Answer): Answer {
  if (missing === undefined) return answer();
  try {
    const answered = answer();
    const { value } = answered;
    return { ...answered, value: Array.isArray(value) ? value.map((row) => row.map(asRefError)) : asRefError(value) };
  } catch (failure) {
    if (isFormulaError(failure)) throw invalidRefError(missing);
    throw failure;
  }
}
