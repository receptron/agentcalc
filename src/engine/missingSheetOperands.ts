/**
 * A reference to a sheet the workbook lacks, standing alone as an operand of a cell's formula as written: its #REF! is
 * the formula's error whichever side of an operator it stands, as an argument a call always reads is
 * (missingSheetPrecedence.ts). A bracketed group of the formula that is no union, with such an operand among its own,
 * counts as that operand. Only that form counts: one sheet named once, a cell, range, column or row on the grid,
 * written without spaces. Anything else, inside a call's argument included, keeps the first error in turn. */

import { invalidRefError, isFormulaError } from "./formulaError";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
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
}

interface Slot {
  readonly operands: Operand[];
  last: FormulaToken | undefined;
}

type FrameKind = "formula" | "call" | "group" | "constant";

interface Frame {
  readonly kind: FrameKind;
  readonly closer: string;
  slot: Slot;
  slots: number;
  /** The missing reference its first expression stands for. */
  missing: string | undefined;
}

interface Reading {
  readonly frames: Frame[];
  broken: boolean;
  /** The last token read that is not a space. */
  previous: FormulaToken | undefined;
}

const VALUE_KINDS = new Set(["word", "number", "text", "error"]);
const VALUE_CLOSERS = new Set([")", "}", "%"]);

/** Whether `token` can end a whole value: a name, number, text, error, closing bracket or percent. */
const endsValue = (token: FormulaToken | undefined): boolean => token !== undefined && (VALUE_KINDS.has(token.kind) || VALUE_CLOSERS.has(token.text));

const newOperand = (afterValue: boolean): Operand => ({ pieces: [], afterValue, groups: 0, groupMissing: undefined });
const newSlot = (): Slot => ({ operands: [newOperand(true)], last: undefined });
const newFrame = (kind: FrameKind, closer: string): Frame => ({ kind, closer, slot: newSlot(), slots: 0, missing: undefined });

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

/** Ends the expression of `frame`, noting the missing reference its first expression stands for. */
function closeSlot(frame: Frame, sheetNames: readonly string[]): void {
  const missing = frame.slot.operands.map((operand) => operandMissing(operand, sheetNames)).find((found) => found !== undefined);
  if (frame.slots === 0) frame.missing = missing;
  frame.slots += 1;
}

/** Whether a `(` after `before` opens a call's arguments: it follows a name or a closing bracket. */
const opensCall = (before: FormulaToken | undefined): boolean => before !== undefined && (before.kind === "word" || before.text === ")");

/** The frame the opening bracket `text` starts inside `outer`; nothing inside an array constant is weighed. */
function openedFrame(reading: Reading, text: string, outer: Frame): Frame {
  const kind: FrameKind = outer.kind === "constant" || text === "{" ? "constant" : opensCall(reading.previous) ? "call" : "group";
  return newFrame(kind, CLOSER_OF[text] ?? "");
}

/** Ends `frame` at its closing bracket and notes it in the operand of the frame around it: a group that is no union
 *  stands for the missing reference its expression has. */
function closeFrame(reading: Reading, frame: Frame, sheetNames: readonly string[]): void {
  closeSlot(frame, sheetNames);
  reading.frames.pop();
  const outer = reading.frames.at(-1);
  const operand = outer?.slot.operands.at(-1);
  if (outer === undefined || operand === undefined) return;
  operand.groups += 1;
  operand.groupMissing = frame.kind === "group" && frame.slots === 1 ? frame.missing : undefined;
  outer.slot.last = { kind: "other", text: frame.closer };
}

/** `reading` after `token`. */
function readToken(reading: Reading, token: FormulaToken, sheetNames: readonly string[]): Reading {
  const frame = reading.frames.at(-1);
  if (reading.broken || frame === undefined) return reading;
  const opens = token.kind === "other" && CLOSER_OF[token.text] !== undefined;
  const closes = token.kind === "other" && (token.text === ")" || token.text === "}");
  if (opens) reading.frames.push(openedFrame(reading, token.text, frame));
  else if (closes) closeOrBreak(reading, frame, token.text, sheetNames);
  else if (token.text === ARGUMENT_SEPARATOR && frame.kind !== "formula" && frame.kind !== "constant") {
    closeSlot(frame, sheetNames);
    frame.slot = newSlot();
  } else stepSlot(frame.slot, token);
  if (token.text.trim() !== "") reading.previous = token;
  return reading;
}

/** Closes `frame` at the bracket `closing`, or marks the reading broken where that bracket does not close it. */
function closeOrBreak(reading: Reading, frame: Frame, closing: string, sheetNames: readonly string[]): void {
  if (frame.kind === "formula" || frame.closer !== closing) reading.broken = true;
  else closeFrame(reading, frame, sheetNames);
}

/** Whether `token` holds a `[`: a structured reference, or another workbook's name quoted or not. */
const holdsBracket = (token: FormulaToken): boolean => (token.kind === "other" || token.kind === "sheet") && token.text.includes("[");

/** The first operand of the formula `written` that is nothing but a reference on a sheet not among `sheetNames`, or a
 *  bracketed expression with such an operand; nothing where its brackets do not pair, or where a structured
 *  reference's brackets could hold operator text. Pure. */
export function missingSheetOperand(written: string, sheetNames: readonly string[] | undefined): string | undefined {
  if (sheetNames === undefined || !written.includes("!")) return undefined;
  const tokens = formulaTokens(written, SPREADSHEET_ERRORS);
  if (tokens.some(holdsBracket)) return undefined;
  const start: Reading = { frames: [newFrame("formula", "")], broken: false, previous: undefined };
  const read = tokens.reduce((reading: Reading, token) => readToken(reading, token, sheetNames), start);
  const [formula, ...open] = read.frames;
  if (read.broken || formula === undefined || open.length > 0) return undefined;
  closeSlot(formula, sheetNames);
  return formula.missing;
}

const asRefError = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? REF_ERROR : value);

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
