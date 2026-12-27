/**
 * A range chain waiting on INDEX calls that pick from references written in them (`A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))`):
 * where each such call stands, so a reader can write each in its turn as the reference it picks and read that
 * reference, as Excel does, rather than the cells' values the chain's evaluation answers. Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import { wholeChainAwaitingCall, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { parseFunctionArgs } from "./expressionText";
import { unionPieces } from "./referenceAreas";
import { answersTable } from "./registry";
import { isSoleRangeReference } from "./spillCandidate";
import { referenceBounds } from "./referenceArithmetic";
import { closingBracket } from "./referenceCalls";
import { calledNames } from "./answersAlike";
import { isCellReferenceArgument } from "./cellReferenceArgument";
import { namesPieceByPieceCall } from "./pieceByPieceCalls";

// INDEX(reference, row_num, [column_num], [area_num]): where area_num is, and how many arguments there are at least and at most.
export const INDEX_AREA_ARGUMENT = 3;
const INDEX_FEWEST_ARGUMENTS = 2;
export const INDEX_MOST_ARGUMENTS = 4;

/** Where a call stands in a text: its first character and the one after its `)`. */
export interface CallSpan {
  readonly start: number;
  readonly end: number;
}

/** Whether `text` is one range reference of more than one cell. */
function spansSeveralCells(text: string): boolean {
  const bounds = isSoleRangeReference(text) ? referenceBounds(text) : null;
  return bounds !== null && (bounds.endRow > bounds.startRow || bounds.endCol > bounds.startCol);
}

/** Whether INDEX's row or column is written with an array (`INDEX(A1:C3,{0},2)`) or a range of several cells
 *  (`INDEX(A1:A4,B1:B2)`): INDEX then answers element by element, values rather than a reference. */
export const liftsOverPositions = (args: readonly string[]): boolean =>
  args.slice(1, INDEX_AREA_ARGUMENT).some((arg) => answersTable(arg.trim()) || spansSeveralCells(arg.trim()));

const WHOLE_INDEX_CALL = /^INDEX\(/i;

/** Whether `text` is one INDEX call, written right after its name, picking from a reference or union written in it, each
 *  area bounded, with positions that answer no table: it then names a reference or answers an error, whatever its
 *  positions evaluate to. */
export function picksWrittenReference(text: string): boolean {
  const open = text.indexOf("(");
  if (!WHOLE_INDEX_CALL.test(text) || closingBracket(blankedLiterals(text), open) !== text.length - 1) return false;
  const args = parseFunctionArgs(text.slice(open + 1, -1));
  const enough = args.length >= INDEX_FEWEST_ARGUMENTS && args.length <= INDEX_MOST_ARGUMENTS;
  const areas = unionPieces(args[0] ?? "");
  return enough && areas !== null && areas.every((area) => referenceBounds(area) !== null) && !liftsOverPositions(args);
}

/** Where each token starts in the text it was cut from. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((at, token) => {
    starts.push(at);
    return at + token.text.length;
  }, 0);
  return starts;
}

/** The span of `operand` in the text `tokens` were cut from. */
const operandSpan = (operand: RangeOperand, tokens: readonly FormulaToken[], starts: readonly number[]): CallSpan => {
  const start = starts[operand.first] ?? 0;
  return { start, end: (starts[operand.last] ?? 0) + (tokens[operand.last]?.text.length ?? 0) };
};

const NAMES_INDEX = /INDEX\(/i;

// Readers whose later arguments are numbers each answer is lifted over (`LARGE(range,{1;2})`): only the first is a range.
const READS_FIRST_RANGE_ONLY = new Set([
  "LARGE",
  "SMALL",
  "PERCENTILE",
  "PERCENTILE.INC",
  "PERCENTILE.EXC",
  "QUARTILE",
  "QUARTILE.INC",
  "QUARTILE.EXC",
  "TRIMMEAN",
]);

/** Whether the reader `name` reads argument `at` as a range of values, so an INDEX end there may be read as its pick. */
export const readsRangeAt = (name: string, at: number): boolean => at === 0 || !READS_FIRST_RANGE_ONLY.has(name);

/** The readers of range values whose arguments ending at INDEX calls are read as the reference they pick, in turn. */
export const READS_INDEX_ENDS: ReadonlySet<string> = new Set([
  "SUM",
  "PRODUCT",
  "SUMSQ",
  "COUNT",
  "COUNTA",
  "AVERAGE",
  "AVERAGEA",
  "MIN",
  "MINA",
  "MAX",
  "MAXA",
  "MEDIAN",
  "MODE",
  "MODE.SNGL",
  "STDEV",
  "STDEV.S",
  "STDEV.P",
  "STDEVA",
  "STDEVP",
  "STDEVPA",
  "VAR",
  "VAR.S",
  "VAR.P",
  "VARA",
  "VARP",
  "VARPA",
  "DEVSQ",
  "AVEDEV",
  "GEOMEAN",
  "HARMEAN",
  "KURT",
  "SKEW",
  "SKEW.P",
  "LARGE",
  "SMALL",
  "PERCENTILE",
  "PERCENTILE.INC",
  "PERCENTILE.EXC",
  "QUARTILE",
  "QUARTILE.INC",
  "QUARTILE.EXC",
  "TRIMMEAN",
]);

/** The spans of the INDEX calls among the operands of `text`, left to right, when the whole of it, without spaces at
 *  either end, is one range chain waiting on a call whose operands are references and INDEX calls written alone that
 *  `picksWrittenReference` permits; null for any other text, which is read as before. */
function indexRangeEndCalls(text: string): CallSpan[] | null {
  if (!text.includes(":") || !NAMES_INDEX.test(text) || text !== text.trim()) return null;
  const tokens = formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS);
  const calls = wholeChainAwaitingCall(tokens)?.filter((operand) => operand.kind !== "reference") ?? [];
  const starts = tokenStarts(tokens);
  const spans = calls.map((call) => (call.kind === "call" && !call.bracketed && call.sheet === null ? operandSpan(call, tokens, starts) : null));
  const permitted = spans.length > 0 && spans.every((span) => span !== null && picksWrittenReference(text.slice(span.start, span.end)));
  return permitted ? spans.filter((span) => span !== null) : null;
}

/** The first of `indexRangeEndCalls`, or null. */
export const indexRangeEnd = (text: string): CallSpan | null => indexRangeEndCalls(text)?.[0] ?? null;

// What a drawing INDEX end's positions may call beside its one draw: functions of scalars that call each argument at
// most once, so with no reference, array or name beside them nothing in the positions is evaluated twice.
const SCALAR_CALLS = new Set([
  "IF",
  "IFS",
  "CHOOSE",
  "SWITCH",
  "IFERROR",
  "IFNA",
  "INT",
  "ROUND",
  "ROUNDUP",
  "ROUNDDOWN",
  "TRUNC",
  "ABS",
  "MOD",
  "SIGN",
  "NOT",
  "AND",
  "OR",
]);
const DRAWS = new Set(["RAND", "RANDBETWEEN"]);
// A run of name characters not inside a number (`1E3`, `2.5`).
const NAME_RUN = /(?<![\w.])[A-Za-z_][\w.]*/g;

/** The spans of the one INDEX call ending the range `arg`, when `arg` names no sheet and the call either answers alike
 *  or its positions call one `RAND` or `RANDBETWEEN` beside scalar functions only (`SCALAR_CALLS`), with no reference,
 *  array or other name in them; null for anything else. Its pick then draws once at most, and no other operand of the
 *  chain can fail ahead of it. */
export function soleIndexEnd(arg: string, answersAlike: (text: string) => boolean): CallSpan | null {
  const calls = indexRangeEndCalls(arg);
  const [end] = calls ?? [];
  if (calls?.length !== 1 || end === undefined || blankedLiterals(arg).includes("!")) return null;
  const call = arg.slice(end.start, end.end);
  const [reference = "", ...positions] = parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1));
  // A union or bracketed end drawn through a choice is not read ahead (referenceCalls.ts reads nothing beside a drawn
  // choice), so it is read here; one drawing otherwise may have drawn there already.
  if (!isCellReferenceArgument(reference)) return namesPieceByPieceCall(blankedLiterals(positions.join(","))) && positionsDrawOnce(positions) ? end : null;
  return (answersAlike(call) && positionsPlain(positions)) || positionsDrawOnce(positions) ? end : null;
}

/** Whether an INDEX call's positions (`written`) name no range and call only scalar functions: a nested reference call
 *  there would resolve to a range the reader lifts over before the pick is taken. */
function positionsPlain(written: readonly string[]): boolean {
  const positions = blankedLiterals(written.join(","));
  return !positions.includes(":") && calledNames(positions).every((name) => SCALAR_CALLS.has(name.toUpperCase()));
}

/** Whether an INDEX call's positions (`written`) call one draw beside scalar functions only, naming nothing else. */
export function positionsDrawOnce(written: readonly string[]): boolean {
  const positions = blankedLiterals(written.join(","));
  if (positions.includes("{")) return false;
  const names = Array.from(positions.matchAll(NAME_RUN), (run) => ({
    name: run[0].toUpperCase(),
    called: positions[(run.index ?? 0) + run[0].length] === "(",
  }));
  // A bare name, a logical literal included, is refused: the evaluator may write it otherwise than the cell does.
  const permitted = names.every(({ name, called }) => called && (SCALAR_CALLS.has(name) || DRAWS.has(name)));
  return permitted && names.filter(({ name, called }) => called && DRAWS.has(name)).length === 1;
}

// What an argument left unread beside a read INDEX end may call: draws and number functions, none answering a reference.
const BESIDE_READ_ENDS = new Set([...DRAWS, "NA", "INT", "ROUND", "ROUNDUP", "ROUNDDOWN", "TRUNC", "ABS", "MOD", "SIGN"]);

/** Whether `arg`, left unread beside an argument whose INDEX end is read, calls only what answers numbers
 *  (`BESIDE_READ_ENDS`): a call answering a reference (`TRIMRANGE`, `IF`, `OFFSET`) would be read otherwise beside it. */
export const standsBesideReadEnds = (arg: string): boolean => calledNames(blankedLiterals(arg)).every((name) => BESIDE_READ_ENDS.has(name.toUpperCase()));

const LOGICAL_LITERAL = /(?<![\p{L}\p{N}_.])(?:TRUE|FALSE)(?![\p{L}\p{N}_.])/iu;

/** Whether `text` writes a logical literal in any spelling: the evaluator writes it in one, so the call would no longer
 *  read as the cell's whole formula where the cell spells it otherwise. */
export const writesLogical = (text: string): boolean => LOGICAL_LITERAL.test(blankedLiterals(text));
