/**
 * The reference an IFERROR, IFNA or LET beside a range operator passes through, as Excel reads it (`A1:IFERROR(B2,1)`
 * is `A1:B2`). Only these forms are permitted, each read from the call's text (as the engine has written it in by
 * then):
 * - IFERROR or IFNA of two arguments whose first is a plain cell: that cell when the call does not catch its value
 *   (as its handler decides); when the call catches it, the second argument when that is a plain reference.
 * - IFERROR or IFNA of two arguments whose first may answer anew (a draw, a clock read or a function the engine does
 *   not know) or answers a value, never a reference, by its grammar (valueGrammar.ts), and whose second is one plain
 *   cell, where the reader may read it ahead (`readsAnewAhead`) and lifted over no operand that may answer a table: the
 *   first is read once, ahead, as a choosing call's drawn deciding argument is (unionCalls.ts); where the call catches
 *   its one value, the second when it holds no error (or unread, where `passesCalculatedFallback`); else the error the range end then answers (the call's own error,
 *   #NUM! past the doubles, else #VALUE!), so the first is never read again. A drawing first that is a pick (an IF,
 *   IFS, CHOOSE or SWITCH given a count it takes, each of whose arguments is a plain cell, perhaps bracketed, a written
 *   value, answers a value by its grammar or is a pick) is read, where `readsPicksAhead` holds (the call ends a range
 *   beside one cell in the cell's own formula as written, nothing glued to it, and nothing else there draws), by deciding its deciding arguments once each, as its
 *   handler does (choiceOutcome.ts), and reading the argument it picks so: a picked cell the call does not catch is
 *   passed, one on a sheet the workbook does not have read as its value. Any other first is read as one value.
 * - The same with a first that answers a value by its grammar, drawing or not, and a second that is a plain range
 *   reference (`A1:A1` included) `holdsWrittenValues` admits and that holds no error (unread, where `passesCalculatedFallback`), all
 *   told before the first is calculated: where the call catches the first's one value, the second.
 * - LET whose bound values and calculation are plain references or names bound to them (plainLetReference.ts): that
 *   reference, read nowhere, where the reader permits it (`passesPlainLetsUnread`) and its name touches its bracket.
 * - Any other such LET, or else the one cell the injected `letReference` reads with its names written in place and its
 *   choosing calls decided (`LET(x,IF(c,C1,A1),x)`, as writtenLetEnd.ts permits), when the LET answers what that
 *   reference does. Holding an error, it passes only for a LET written in ASCII (a name outside it may make LET read
 *   another reference than written): a plain reference where `passesErrors` permits, a decided one where
 *   `passesDecidedErrors` does, the call written so that no error of its own writing can equal the cell's.
 * Where `passesErrors` permits (errorPassingPermit.ts: the range is the whole formula or a whole argument of a plain
 * reader, and nothing in the formula draws or hides behind a name), a reference a catcher with a plain cell first or a
 * plain-reference LET passes is the call's answer whatever its cells hold (a calculated first's fallback only where
 * `passesCalculatedErrors`, the range a whole argument of a plain reader so passing changes no spill, the first reads
 * no cell and draws nothing, so no loop pass calculates it differently, and the fallback names no sheet): an error in them is read only where the
 * range's cells are (`ROWS(IFNA(B3,A1):A5)` is `ROWS(B3:A5)` beside B3 holding #DIV/0!), as an IF in the call's place
 * reads it. Elsewhere such a reference passes only where its cells hold no error, as on main.
 * Each is a call only with its name written against its bracket: `IFERROR (B2,1)` is a name, no call, as the evaluator
 * reads it. Neither is followed when an argument is a reference to a sheet the workbook does not have.
 * Anything else passes nothing here and is read as on main: nothing but plain references and such a first argument is
 * evaluated here, each once per reading of the call, so a catcher costs what an IF or CHOOSE beside `:` in its place costs.
 * Pure: evaluation, LET's argument count and written reference, whether a text answers alike or a value and the sheet
 * check are injected.
 */

import { callParts, chosenAnswer, type Evaluate } from "./unionCalls";
import { answersAgree, answersAgreeErrorsIncluded, holdsNoError } from "./answersAgree";
import { isPlainCell, isPlainReference, plainLetReference, type TakesLetArguments } from "./plainLetReference";
import { CHOICE_OUTCOMES, iferrorOutcome, ifnaOutcome } from "./choiceOutcome";
import { wholeCall } from "./heldDecisions";
import { stripOuterParens } from "./outerParens";
import { isWrittenValue } from "./writtenValue";
import { adjacentCallParts } from "./writtenReferenceChoice";
import { cellsOf, isCellArray, scalarOf } from "./cellArray";
import { finiteOrNum, isSpreadsheetErrorValue, VALUE_ERROR } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";
import { wordsBesideCalls } from "./passingRangeEnd";

/** How a call written directly beside a range operator is read: a plain reference evaluated with a table kept
 *  whole, LET's argument count, and whether an argument is a reference on a sheet the workbook does not have. */
export interface PassingReader {
  evaluateKeepingTables: Evaluate;
  takesLetArguments: TakesLetArguments;
  namesMissingSheet: (text: string) => boolean;
  /** The one cell a LET call answers with its names written in place, its choosing calls decided; null for none or
   *  where calculating the LET again could answer, draw or call back differently. */
  letReference: (text: string) => string | null;
  /** Whether `text` answers alike however often it is calculated: no draw, clock read or unknown function. */
  answersAlike: (text: string) => boolean;
  /** Whether `text` answers a value, never a reference, by its grammar (valueGrammar.ts). */
  answersValue: (text: string) => boolean;
  /** Whether a calculated first argument can be calculated ahead here: the call stands in no argument read
   *  only when needed, and taking it out of the formula leaves no other reference call out of its turn
   *  (choiceRanges.ts `readsCallAhead`). */
  readsAnewAhead: boolean;
  /** `readsAnewAhead`, and the call stands in no call refused for its argument count, whose arguments are never read. */
  readsValueAhead: boolean;
  /** `readsValueAhead`, the call ends a range beside one cell in the cell's own formula as written, nothing glued to
   *  it, and nothing else written there draws, so a drawing pick decided ahead takes its draws in their written turn
   *  (choiceRanges.ts `decidesPickAhead`). */
  readsPicksAhead: boolean;
  /** Whether the choosing function `name` takes `count` arguments, as registered and as IFS takes them in pairs. */
  takesChoiceArguments: (name: string, count: number) => boolean;
  /** Whether the call `text` is lifted over an operand that may answer a table (registry.ts `liftedOperands`): its
   *  answer is then a table, whose shape one value read ahead does not tell. With `heldValuesAside`, a LET name's held
   *  value that is one value is no such operand. */
  liftsOverTable: (text: string, heldValuesAside: boolean) => boolean;
  /** Whether the plain reference `text` lies on the formula's own sheet, away from its cell, and holds only values written
   *  as such or blanks no table could spill into, told without calculating anything: reading it ahead reads nothing more. */
  holdsWrittenValues: (text: string) => boolean;
  /** The reference `call` stands for once it has passed `reference`: the whole line written out to the grid where the
   *  cell's formula passes that whole line and `call` writes it (wholeReferences.ts `boundWithPassedLines`), else the
   *  reference itself. */
  widened: (reference: string, call: string) => string;
  /** Whether a reference whose cells hold an error may be passed: only where the cell's own formula permits it
   *  (errorPassingPermit.ts); elsewhere a reader around the call may already read the argument as one value. */
  passesErrors: boolean;
  /** `passesErrors`, and a LET deciding a call may pass its decided cell holding an error: the LET as written is one
   *  errorPassingPermit.ts `isPermittedDecidedLet` lists. */
  passesDecidedErrors: boolean;
  /** `passesErrors`, and the range is a whole argument of a plain reader, neither the whole formula nor an outer choice's
   *  deciding argument: a catcher with a calculated first may pass its fallback holding an error only there, since a
   *  spill it would newly answer is one an earlier cell may already have read past. */
  passesCalculatedErrors: boolean;
  /** Whether a plain LET (plainLetReference.ts) may pass its reference unread: it stands where a LET's names may be
   *  written in place (writtenLetEnd.ts `mayWriteLetBeside`, beside one cell, a whole argument of a plain reader, the
   *  formula around it calling only plain readers and choices, in ASCII), and the cell's own formula writes no whole
   *  row or column (bounded before the LET is read, probing the sheet) and may have its chains
   *  read (chosenArgument.ts `cellFormulaAnswersAlike`: no draw, sampler, clock, defined name, database function or
   *  callback, at most one range operator beside a call). */
  passesPlainLetsUnread: boolean;
}

const FALLBACK_ARGUMENTS = 2;
// Outside ASCII a name may upper-case to another name or a cell (`ı1` to `I1`, `ﬀ` to `FF`) LET does not read alike.
const OUTSIDE_ASCII = /[^\t-\r\x20-\x7e]/;
const PASSING_DIRECTLY: ReadonlySet<string> = new Set(["IFERROR", "IFNA", "LET"]);
const CELL_FREE_CALLS: ReadonlySet<string> = new Set(["NA", "SQRT"]);
// A sheet name is refused: joined to the range's other end it reads that end on the other sheet too.
const OWN_SHEET_REFERENCE = /^\s*\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?\s*$/i;

/** Whether a calculated first argument is numbers and operators with only `CELL_FREE_CALLS`: it reads no cell and draws
 *  nothing, so a loop through the passed range calculates it alike on every pass and catches no provisional answer. */
const readsAndDrawsNothing = (first: string): boolean => wordsBesideCalls(first, CELL_FREE_CALLS)?.length === 0;

/** Whether a caught calculated `first`'s fallback `second` may pass unread whatever its cells hold: only cells written on
 *  the formula's own sheet, beside a first that reads no cell and draws nothing, where the reader permits. */
const passesCalculatedFallback = (first: string, second: string, reader: PassingReader): boolean =>
  reader.passesCalculatedErrors && readsAndDrawsNothing(first) && OWN_SHEET_REFERENCE.test(second);

/** Whether `text` is an IFERROR, IFNA or LET call, which only `directlyPassed` reads beside a range operator. */
export const passesDirectly = (text: string): boolean => PASSING_DIRECTLY.has(callParts(text)?.name ?? "");

/** Whether IFERROR or IFNA, named `name`, catches `value`, as its handler decides (choiceOutcome.ts). */
function catches(name: string, value: CellValue | null): boolean {
  const outcome = (name === "IFERROR" ? iferrorOutcome : ifnaOutcome)([], () => value);
  return "at" in outcome;
}

/** IFERROR's or IFNA's passed argument: as a plain cell first argument passes it (`cellFallbackPassed`), or a
 *  calculated one (`calculatedFallbackPassed`); else null. */
function fallbackPassed(name: string, args: string[], reader: PassingReader): string | null {
  const [first = "", second = ""] = args;
  if (args.length !== FALLBACK_ARGUMENTS) return null;
  if (isPlainCell(first)) return cellFallbackPassed(name, first, second, reader);
  if (isPlainReference(first)) return null;
  if (isPlainCell(second)) return calculatedFallbackPassed(name, first, second, reader);
  return isPlainReference(second) && reader.holdsWrittenValues(second) ? calculatedRangeFallbackPassed(name, first, second, reader) : null;
}

/** `written`, a plain reference, where the reader passes errors (read unread) or its cells hold none; else null. */
function settled(written: string, reader: PassingReader): string | null {
  return reader.passesErrors || holdsNoError(reader.evaluateKeepingTables(written)) ? written.trim() : null;
}

/** The first, a plain cell, unless the call catches its value; then the second where that is a plain reference; else
 *  null. Either holding an error passes only where `passesErrors`. */
function cellFallbackPassed(name: string, first: string, second: string, reader: PassingReader): string | null {
  const value = reader.evaluateKeepingTables(first);
  if (isCellArray(value)) return null;
  if (!catches(name, value)) return reader.passesErrors || holdsNoError(value) ? first.trim() : null;
  return isPlainReference(second) ? settled(second, reader) : null;
}

/** For a first argument that may answer anew or answers a value by its grammar, read once (`readFirst`), and a second
 *  that is one plain cell: as `uncaughtEnd` where the call does not catch the first's one value; else that second cell,
 *  unread where `passesCalculatedFallback`, else when it holds no error, else its error code. Every answer involved is then one cell or one value, so nothing in place
 *  of the call loses a table's shape (the first argument's, as `liftsOverTable` rules out its lift). Null, decided
 *  before anything is read, where it may not be read ahead, where the call is lifted over a table, and for a first
 *  answering alike that may answer a reference (`(B2)`, `IF(…)`, `INDEX(…)`): read as a value, the reference it passes
 *  would be lost. */
function calculatedFallbackPassed(name: string, first: string, second: string, reader: PassingReader): string | null {
  if (!readsFirstAhead(name, first, second, reader)) return null;
  const uncaught = uncaughtEnd(name, readFirst(first, reader));
  if (uncaught !== null) return uncaught;
  if (passesCalculatedFallback(first, second, reader)) return second.trim();
  const fallback = reader.evaluateKeepingTables(second);
  return holdsNoError(fallback) ? second.trim() : endErrorCode(fallback);
}

/** As `calculatedFallbackPassed`, for a second that is a range of written values (`holdsWrittenValues`) and a first
 *  answering a value by its grammar, a draw included (one answering a reference would lose it): null unless
 *  `passesCalculatedFallback` or the second's cells hold no error, read before the first, so no read of the first is ever discarded; else the second
 *  where the call catches the first's one value, and the error code the range end answers where it does not. */
function calculatedRangeFallbackPassed(name: string, first: string, second: string, reader: PassingReader): string | null {
  if (!reader.answersValue(first) || !readsFirstAhead(name, first, second, reader)) return null;
  if (!passesCalculatedFallback(first, second, reader) && !holdsNoError(reader.evaluateKeepingTables(second))) return null;
  const value = reader.evaluateKeepingTables(first);
  return value === null || isCellArray(value) || !catches(name, value) ? endErrorCode(value) : second.trim();
}

/** A catcher's first argument read once: its one value, and the plain cell a pick picked, if it did. */
interface FirstReading {
  value: FormulaValue | null;
  cell?: string;
}

const PICKING: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);

/** `text` as a pick (module header) parts, or null where it is none; read from its text alone. */
function pickParts(text: string, reader: PassingReader): { name: string; args: string[] } | null {
  const parts = wholeCall(text);
  if (parts === null || !PICKING.has(parts.name) || !reader.takesChoiceArguments(parts.name, parts.args.length)) return null;
  const permitted = (arg: string): boolean =>
    isPlainCell(stripOuterParens(arg)) || isWrittenValue(arg) || reader.answersValue(arg) || pickParts(arg, reader) !== null;
  return parts.args.every(permitted) ? parts : null;
}

/** `text` read once: a plain cell's value and the cell, unless on a missing sheet; a drawing pick by the argument it
 *  picks; else its value. */
function readFirst(text: string, reader: PassingReader): FirstReading {
  const cell = stripOuterParens(text).trim();
  if (isPlainCell(cell))
    return reader.namesMissingSheet(cell) ? { value: reader.evaluateKeepingTables(cell) } : { value: reader.evaluateKeepingTables(cell), cell };
  const parts = reader.answersValue(text) || !reader.readsPicksAhead ? null : pickParts(text, reader);
  if (parts === null) return { value: reader.evaluateKeepingTables(text) };
  const decided = decidedPick(parts, reader);
  return "at" in decided ? readFirst(parts.args[decided.at] ?? "", reader) : { value: decided.value };
}

/** The argument the pick `parts` answers with, or the one value it answers instead, each deciding argument read once;
 *  a deciding table is that value, as the whole call would answer one. */
function decidedPick(parts: { name: string; args: string[] }, reader: PassingReader): { at: number } | { value: FormulaValue | null } {
  const table: { value?: FormulaValue } = {};
  const outcome = (CHOICE_OUTCOMES[parts.name] ?? (() => ({ value: VALUE_ERROR })))(parts.args, (at) => {
    const value = reader.evaluateKeepingTables(parts.args[at] ?? "");
    if (!isCellArray(value)) return value;
    table.value ??= value;
    return VALUE_ERROR;
  });
  return table.value === undefined ? outcome : { value: table.value };
}

/** What the range end answers where the call does not catch the first's one `reading`: the cell a pick picked, else
 *  the error code it fails with; null where the call catches it. */
function uncaughtEnd(name: string, reading: FirstReading): string | null {
  const { value, cell } = reading;
  if (isCellArray(value)) return endErrorCode(value);
  if (cell !== undefined) return catches(name, value) ? null : cell;
  return value !== null && catches(name, value) ? null : endErrorCode(value);
}

/** Whether the catcher's calculated first argument may be read ahead: as the reader permits for one that answers anew,
 *  or for one answering alike that answers a value by its grammar, and with the call lifted over no table. */
function readsFirstAhead(name: string, first: string, second: string, reader: PassingReader): boolean {
  const alike = reader.answersAlike(first);
  const ahead = alike ? reader.readsValueAhead && reader.answersValue(first) : reader.readsAnewAhead;
  // Only a first answering alike reads a held value as one value: a draw beside a call still lifted over one is held back.
  return ahead && !reader.liftsOverTable(`${name}(${first},${second})`, alike);
}

/** The error a range end answering `value` fails with: its own error where it is one, #NUM! for a number past the
 *  doubles, else #VALUE!. */
export function endErrorCode(value: FormulaValue | null): string {
  const single = value !== null && cellsOf(value).length === 1 ? scalarOf(value) : VALUE_ERROR;
  const read = typeof single === "number" ? finiteOrNum(single) : single;
  return isSpreadsheetErrorValue(read) ? read.code : VALUE_ERROR.code;
}

/** LET's plain reference, unread where the reader permits (`passesPlainLetsUnread`); else it, or the reference the LET
 *  answers written in place, when the LET answers what that reference does: an error included only for a LET written in
 *  ASCII, where the reader passes errors for a plain reference and decided errors for a decided one. */
function letPassed(text: string, reader: PassingReader): string | null {
  const plain = plainLetReference(text, reader.takesLetArguments);
  // Reading the cell to compare would calculate it, so a cell depending on this formula would loop where the reference written does not.
  if (plain !== null && reader.passesPlainLetsUnread && adjacentCallParts(text) !== null) return plain;
  const passed = plain ?? reader.letReference(text);
  if (passed === null) return null;
  const errorsPass = plain === null ? reader.passesDecidedErrors : reader.passesErrors;
  const agree = errorsPass && !OUTSIDE_ASCII.test(text) ? answersAgreeErrorsIncluded : answersAgree;
  return agree(reader.evaluateKeepingTables(text), reader.evaluateKeepingTables(passed)) ? passed : null;
}

/** The reference the IFERROR, IFNA or LET call `text` passes through, as written; null for any other text and
 *  for any such call outside the permitted forms. */
export function directlyPassed(text: string, reader: PassingReader): string | null {
  const call = adjacentCallParts(text);
  // A reference to a missing sheet is left to main's reading, which keeps its answer.
  if (call === null || call.args.some(reader.namesMissingSheet)) return null;
  if (call.name === "LET") return letPassed(text, reader);
  return call.name === "IFERROR" || call.name === "IFNA" ? fallbackPassed(call.name, call.args, reader) : null;
}

/** What the call `text` beside a range operator passes on, as written: an IFERROR, IFNA or LET by `directlyPassed`,
 *  widened only once passed, any other call as on main (`chosenAnswer`, deciding by `evaluate`). */
export function passedThrough(text: string, reader: PassingReader, evaluate: Evaluate): string | null {
  if (!passesDirectly(text)) return chosenAnswer(text, evaluate);
  const passed = directlyPassed(text, reader);
  return passed === null ? null : reader.widened(passed, text);
}
